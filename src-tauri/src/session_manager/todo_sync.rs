// 精简版待办本一期 + MD 笔记本二期：服务器化待办/笔记客户端同步引擎。
// 笔记与待办共用同一引擎：kind=note 本子（global-note / note:<account_key>），
// 条目 text 为 MD 正文，标题/标签/置顶编码约定见 notes_codec::encode_note_text。
// 设计与 API 协议见 ~/workspace/resource-hub/NOTES-DESIGN.md：
// - 数据源：资源中心 /api/notes/*（X-Token 鉴权，填 muse-main 等原身份令牌，
//   该身份需在资源中心开启 notes_enabled 笔记权限，无叠号专用令牌，
//   存 settings.resource_hub_*，随加密 state 表落盘，与 feishu_webhook 同级）。
// - 本地缓存 books/items/bindings/agents + server_rev 与 outbox 待推队列
//   持久化在加密 todo_sync 表；启动拉取、本地变更即推（dirty 标记，
//   后台循环 2s 内推送）、30s 轮询增量 sync?since=rev。
// - 离线本地照常改，outbox 计数即未同步条数；恢复联网后自动推。
// - HTTP 客户端必须用 platform::new_reqwest_client_builder()
//   （Android 证书坑，见 d63d07f），禁止裸 reqwest::Client::builder()。
use super::*;
use crate::storage::{
  TodoAgentInfo, TodoBinding, TodoBook, TodoExportSnapshot, TodoItem, TodoOp, TodoSyncState,
};
use serde_json::{json, Value};
use std::collections::HashMap;

pub const TODO_GLOBAL_BOOK_ID: &str = "global-todo";

pub fn todo_book_id_for_account(account_key: &str) -> String {
  format!("todo:{account_key}")
}

pub use crate::notes_codec::{note_book_id_for_account, NOTE_GLOBAL_BOOK_ID};

/// 笔记可见范围的账号身份：哪个叠号账号（及其绑定 agent）。
#[derive(Debug, Clone, Default)]
pub struct TodoActor {
  pub account_key: Option<String>,
}

fn new_op(op_type: &str) -> TodoOp {
  TodoOp {
    op_id: Uuid::new_v4().hyphenated().to_string(),
    op_type: op_type.to_string(),
    ..Default::default()
  }
}

/// 本地删除时间串（回收站时间轴展示用；服务器 deleted_at 原样保存）。
fn local_time_string(ms: u64) -> String {
  let secs = (ms / 1000) as i64 + 8 * 3600; // Asia/Shanghai
  let days = secs.div_euclid(86_400);
  let tod = secs.rem_euclid(86_400);
  // civil-from-days（Howard Hinnant 算法）
  let z = days + 719_468;
  let era = z.div_euclid(146_097);
  let doe = z.rem_euclid(146_097);
  let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
  let y = yoe + era * 400;
  let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  let mp = (5 * doy + 2) / 153;
  let d = doy - (153 * mp + 2) / 5 + 1;
  let m = if mp < 10 { mp + 3 } else { mp - 9 };
  let year = if m <= 2 { y + 1 } else { y };
  format!(
    "{year:04}-{m:02}-{d:02} {:02}:{:02}:{:02}",
    tod / 3600,
    (tod % 3600) / 60,
    tod % 60
  )
}

fn normalize_hub_url(raw: &str) -> Result<String, String> {
  let mut url = raw.trim().trim_end_matches('/').to_string();
  if url.is_empty() {
    return Ok(url);
  }
  if !url.contains("://") {
    url = format!("http://{url}");
  }
  let parsed = Url::parse(&url).map_err(|e| format!("资源中心地址不合法：{e}"))?;
  if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
    return Err("资源中心地址须为 http(s)://主机:端口".to_string());
  }
  Ok(url.trim_end_matches('/').to_string())
}

fn normalize_hub_token(raw: &str) -> String {
  raw.chars().filter(|c| !c.is_whitespace()).collect()
}

// ---------- 服务器实体解析（容错：snake/camel、bool/int、字符串数字） ----------

fn v_str(v: &Value, keys: &[&str]) -> Option<String> {
  keys.iter().find_map(|k| {
    v.get(*k).and_then(|x| match x {
      Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
      Value::Number(n) => Some(n.to_string()),
      _ => None,
    })
  })
}

fn v_i64(v: &Value, keys: &[&str]) -> i64 {
  keys
    .iter()
    .find_map(|k| {
      v.get(*k).and_then(|x| match x {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        Value::Bool(b) => Some(i64::from(*b)),
        _ => None,
      })
    })
    .unwrap_or(0)
}

fn v_bool(v: &Value, keys: &[&str]) -> bool {
  keys.iter().any(|k| match v.get(*k) {
    Some(Value::Bool(b)) => *b,
    Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
    Some(Value::String(s)) => matches!(s.trim(), "1" | "true" | "True"),
    _ => false,
  })
}

fn parse_book(v: &Value) -> Option<TodoBook> {
  let id = v_str(v, &["id"])?;
  Some(TodoBook {
    id,
    kind: v_str(v, &["kind"]).unwrap_or_else(|| "todo".to_string()),
    title: v_str(v, &["title"]).unwrap_or_default(),
    owner_agent: v_str(v, &["owner_agent", "ownerAgent"]),
    account_key: v_str(v, &["account_key", "accountKey"]),
    is_global: v_bool(v, &["is_global", "isGlobal"]),
    rev: v_i64(v, &["rev"]),
  })
}

fn v_raw_str(v: &Value, keys: &[&str]) -> Option<String> {
  keys.iter().find_map(|k| match v.get(*k) {
    Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
    _ => None,
  })
}

fn parse_item(v: &Value) -> Option<TodoItem> {
  let id = v_str(v, &["id"])?;
  let book_id = v_str(v, &["book_id", "bookId"])?;
  let sort_milli = match v.get("sort") {
    Some(Value::Number(n)) => (n.as_f64().unwrap_or(0.0) * 1000.0).round() as i64,
    _ => v_i64(v, &["sort_milli", "sortMilli"]),
  };
  Some(TodoItem {
    id,
    book_id,
    // 笔记 text 是 MD 正文，原样保留（不 trim 首尾空白/缩进）。
    text: v_raw_str(v, &["text"]).unwrap_or_default(),
    done: v_bool(v, &["done"]),
    sort_milli,
    source_kind: v_str(v, &["source_kind", "sourceKind"])
      .unwrap_or_else(|| "human".to_string()),
    source_agent: v_str(v, &["source_agent", "sourceAgent"]),
    version: v_i64(v, &["version"]),
    prev_text: v_raw_str(v, &["prev_text", "prevText"]),
    prev_source_kind: v_str(v, &["prev_source_kind", "prevSourceKind"]),
    prev_source_agent: v_str(v, &["prev_source_agent", "prevSourceAgent"]),
    conflict_of: v_str(v, &["conflict_of", "conflictOf"]),
    deleted_at: v_str(v, &["deleted_at", "deletedAt"]),
    rev: v_i64(v, &["rev"]),
    created: v_str(v, &["created", "created_at", "createdAt"]),
    updated: v_str(v, &["updated", "updated_at", "updatedAt"]),
  })
}

fn parse_binding(v: &Value) -> Option<TodoBinding> {
  Some(TodoBinding {
    account_key: v_str(v, &["account_key", "accountKey"])?,
    agent_name: v_str(v, &["agent_name", "agentName", "agent"])?,
    display_name: v_str(v, &["display_name", "displayName"]),
    rev: v_i64(v, &["rev"]),
  })
}

fn parse_agent(v: &Value) -> Option<TodoAgentInfo> {
  Some(TodoAgentInfo {
    name: v_str(v, &["name", "agent_name", "agentName", "id"])?,
    display_name: v_str(v, &["display_name", "displayName"]),
    role: v_str(v, &["role"]).unwrap_or_default(),
    notes_enabled: v
      .get("notes_enabled")
      .or_else(|| v.get("notesEnabled"))
      .map(|x| x.as_bool().unwrap_or_else(|| x.as_i64().unwrap_or(0) != 0))
      .unwrap_or(false),
  })
}

fn upsert_book(state: &mut TodoSyncState, book: TodoBook) {
  if let Some(slot) = state.books.iter_mut().find(|b| b.id == book.id) {
    *slot = book;
  } else {
    state.books.push(book);
  }
}

fn upsert_item(state: &mut TodoSyncState, item: TodoItem) {
  if let Some(slot) = state.items.iter_mut().find(|i| i.id == item.id) {
    *slot = item;
  } else {
    state.items.push(item);
  }
}

fn upsert_binding(state: &mut TodoSyncState, binding: TodoBinding) {
  if let Some(slot) = state
    .bindings
    .iter_mut()
    .find(|b| b.account_key == binding.account_key)
  {
    *slot = binding;
  } else {
    state.bindings.push(binding);
  }
}

fn upsert_agent(state: &mut TodoSyncState, agent: TodoAgentInfo) {
  if let Some(slot) = state.agents.iter_mut().find(|a| a.name == agent.name) {
    *slot = agent;
  } else {
    state.agents.push(agent);
  }
}

impl SessionManager {
  pub(crate) fn mark_todo_dirty(&self) {
    self.todo_sync_dirty.store(true, Ordering::SeqCst);
  }

  fn bound_agent_name(state: &TodoSyncState, account_key: &str) -> Option<String> {
    state
      .bindings
      .iter()
      .find(|b| b.account_key == account_key)
      .map(|b| b.agent_name.clone())
  }

  /// 确保本地有对应本子（全局本 / 账号本；kind=todo|note），新建时入
  /// outbox upsert_book。返回 book_id。绑定 agent 后 owner 变化也补一条 upsert。
  pub(crate) fn ensure_book_locked(
    store: &mut AccountsStoreFile,
    kind: &str,
    account_key: Option<&str>,
  ) -> String {
    let (book_id, title, is_global) = match (kind, account_key) {
      ("note", None) => (NOTE_GLOBAL_BOOK_ID.to_string(), "全局笔记".to_string(), true),
      ("note", Some(key)) => {
        let alias = store
          .accounts
          .iter()
          .find(|a| format!("{}:{}", a.provider_id.as_str(), a.uuid) == key)
          .map(|a| a.alias.clone())
          .unwrap_or_else(|| "账号".to_string());
        (note_book_id_for_account(key), format!("{alias}的笔记"), false)
      }
      (_, None) => (TODO_GLOBAL_BOOK_ID.to_string(), "全局待办".to_string(), true),
      (_, Some(key)) => {
        let alias = store
          .accounts
          .iter()
          .find(|a| format!("{}:{}", a.provider_id.as_str(), a.uuid) == key)
          .map(|a| a.alias.clone())
          .unwrap_or_else(|| "账号".to_string());
        (todo_book_id_for_account(key), format!("{alias}的待办"), false)
      }
    };
    let owner_agent = account_key.and_then(|key| Self::bound_agent_name(&store.todo_sync, key));
    let existing = store
      .todo_sync
      .books
      .iter()
      .find(|b| b.id == book_id)
      .cloned();
    match existing {
      None => {
        store.todo_sync.books.push(TodoBook {
          id: book_id.clone(),
          kind: kind.to_string(),
          title: title.clone(),
          owner_agent: owner_agent.clone(),
          account_key: account_key.map(ToString::to_string),
          is_global,
          rev: 0,
        });
        let mut op = new_op("upsert_book");
        op.book_id = Some(book_id.clone());
        op.title = Some(title);
        op.owner_agent = owner_agent;
        op.account_key = account_key.map(ToString::to_string);
        op.is_global = Some(is_global);
        op.kind = Some(kind.to_string());
        store.todo_sync.outbox.push(op);
      }
      Some(book) => {
        if owner_agent.is_some() && book.owner_agent != owner_agent {
          if let Some(slot) = store.todo_sync.books.iter_mut().find(|b| b.id == book_id) {
            slot.owner_agent = owner_agent.clone();
          }
          let mut op = new_op("upsert_book");
          op.book_id = Some(book_id.clone());
          op.title = Some(book.title.clone());
          op.owner_agent = owner_agent;
          op.account_key = book.account_key.clone();
          op.is_global = Some(book.is_global);
          op.kind = Some(kind.to_string());
          store.todo_sync.outbox.push(op);
        }
      }
    }
    book_id
  }

  pub(crate) fn ensure_todo_book_locked(
    store: &mut AccountsStoreFile,
    account_key: Option<&str>,
  ) -> String {
    Self::ensure_book_locked(store, "todo", account_key)
  }

  pub(crate) fn ensure_note_book_locked(
    store: &mut AccountsStoreFile,
    account_key: Option<&str>,
  ) -> String {
    Self::ensure_book_locked(store, "note", account_key)
  }

  /// 通用建条（待办/笔记共用）：本地缓存 + outbox create_item。
  /// text 原样存（调用方负责 trim/长度）；forced_id 供旧笔记迁移/导入保 id。
  pub(crate) fn item_create_locked(
    store: &mut AccountsStoreFile,
    book_id: &str,
    text: &str,
    source_kind: &str,
    source_agent: Option<String>,
    forced_id: Option<String>,
  ) -> Option<String> {
    if text.trim().is_empty() {
      return None;
    }
    if let Some(id) = forced_id.as_deref() {
      if let Some(idx) = store.todo_sync.items.iter().position(|i| i.id == id) {
        if store.todo_sync.items[idx].deleted_at.is_none() {
          // 同 id 活条目已存在：幂等返回（迁移/导入保 id 场景，
          // 内容更新走 update 路径，不在这里覆盖）。
          return Some(id.to_string());
        }
        // 同 id 在回收站：复活并写入新内容（restore + update 入
        // outbox），不许假成功把新内容静默丢掉。条目留在原有本子
        // （服务器条目 book 不可变）；delete/restore 不改 version，
        // update 的 base_version 用当前 version 与服务器对齐。
        let base_version = store.todo_sync.items[idx].version;
        let book_id = store.todo_sync.items[idx].book_id.clone();
        let mut restore = new_op("restore_item");
        restore.book_id = Some(book_id.clone());
        restore.item_id = Some(id.to_string());
        restore.base_version = Some(base_version);
        restore.source_kind = Some(source_kind.to_string());
        restore.source_agent = source_agent.clone();
        store.todo_sync.outbox.push(restore);
        let item = &mut store.todo_sync.items[idx];
        item.deleted_at = None;
        if item.text != text {
          item.prev_text = Some(item.text.clone());
          item.prev_source_kind = Some(item.source_kind.clone());
          item.prev_source_agent = item.source_agent.clone();
          item.text = text.to_string();
          item.source_kind = source_kind.to_string();
          item.source_agent = source_agent.clone();
          item.version = base_version + 1;
          let mut op = new_op("update_item");
          op.book_id = Some(book_id);
          op.item_id = Some(id.to_string());
          op.text = Some(text.to_string());
          op.base_version = Some(base_version);
          op.source_kind = Some(source_kind.to_string());
          op.source_agent = source_agent;
          store.todo_sync.outbox.push(op);
        }
        store.todo_sync.items[idx].updated = Some(local_time_string(now_ms()));
        return Some(id.to_string());
      }
    }
    let sort_milli = store
      .todo_sync
      .items
      .iter()
      .filter(|i| i.book_id == book_id && i.deleted_at.is_none())
      .map(|i| i.sort_milli)
      .max()
      .unwrap_or(0)
      + 1000;
    let item_id = forced_id.unwrap_or_else(|| Uuid::new_v4().hyphenated().to_string());
    let now = local_time_string(now_ms());
    store.todo_sync.items.push(TodoItem {
      id: item_id.clone(),
      book_id: book_id.to_string(),
      text: text.to_string(),
      done: false,
      sort_milli,
      source_kind: source_kind.to_string(),
      source_agent: source_agent.clone(),
      version: 1,
      prev_text: None,
      prev_source_kind: None,
      prev_source_agent: None,
      conflict_of: None,
      deleted_at: None,
      rev: 0,
      created: Some(now.clone()),
      updated: Some(now),
    });
    let mut op = new_op("create_item");
    op.book_id = Some(book_id.to_string());
    op.item_id = Some(item_id.clone());
    op.text = Some(text.to_string());
    op.done = Some(false);
    op.sort_milli = Some(sort_milli);
    op.source_kind = Some(source_kind.to_string());
    op.source_agent = source_agent;
    store.todo_sync.outbox.push(op);
    Some(item_id)
  }

  /// 通用改条：text 原样（笔记 MD 不 trim/不截 2000），done 可选；
  /// base_version 链与服务器冲突判定对齐，旧文进 prev_*。
  pub(crate) fn item_update_locked(
    store: &mut AccountsStoreFile,
    item_id: &str,
    text: Option<&str>,
    done: Option<bool>,
    source_kind: &str,
    source_agent: Option<String>,
  ) -> bool {
    let Some(idx) = store.todo_sync.items.iter().position(|i| i.id == item_id) else {
      return false;
    };
    if store.todo_sync.items[idx].deleted_at.is_some() {
      return false;
    }
    let base_version = store.todo_sync.items[idx].version;
    let mut changed = false;
    let mut op = new_op("update_item");
    op.book_id = Some(store.todo_sync.items[idx].book_id.clone());
    op.item_id = Some(item_id.to_string());
    op.base_version = Some(base_version);
    op.source_kind = Some(source_kind.to_string());
    op.source_agent = source_agent.clone();
    if let Some(new_text) = text {
      if !new_text.trim().is_empty() && new_text != store.todo_sync.items[idx].text {
        let item = &mut store.todo_sync.items[idx];
        item.prev_text = Some(item.text.clone());
        item.prev_source_kind = Some(item.source_kind.clone());
        item.prev_source_agent = item.source_agent.clone();
        item.text = new_text.to_string();
        item.source_kind = source_kind.to_string();
        item.source_agent = source_agent.clone();
        op.text = Some(new_text.to_string());
        changed = true;
      }
    }
    if let Some(done) = done {
      if store.todo_sync.items[idx].done != done {
        store.todo_sync.items[idx].done = done;
        op.done = Some(done);
        changed = true;
      }
    }
    if !changed {
      return false;
    }
    store.todo_sync.items[idx].version = base_version + 1;
    store.todo_sync.items[idx].updated = Some(local_time_string(now_ms()));
    store.todo_sync.outbox.push(op);
    true
  }

  pub(crate) fn todo_add_locked(
    store: &mut AccountsStoreFile,
    book_id: &str,
    text: &str,
    source_kind: &str,
    source_agent: Option<String>,
  ) -> Option<String> {
    let clean: String = text.trim().chars().take(2000).collect();
    if clean.is_empty() {
      return None;
    }
    Self::item_create_locked(store, book_id, &clean, source_kind, source_agent, None)
  }

  pub(crate) fn todo_update_locked(
    store: &mut AccountsStoreFile,
    item_id: &str,
    text: Option<&str>,
    done: Option<bool>,
    source_kind: &str,
    source_agent: Option<String>,
  ) -> bool {
    let clean = text.map(|raw| raw.trim().chars().take(2000).collect::<String>());
    Self::item_update_locked(
      store,
      item_id,
      clean.as_deref().filter(|t| !t.is_empty()),
      done,
      source_kind,
      source_agent,
    )
  }

  // ---------- MD 笔记本二期（kind=note，复用同一同步引擎） ----------

  /// 新建笔记：标题/标签/置顶/来源编码进 text 首行+meta（见 notes_codec），
  /// 编码后超服务器上限返回 Err（不静默截断，编辑器保留草稿）。
  #[allow(clippy::too_many_arguments)]
  pub(crate) fn note_create_locked(
    store: &mut AccountsStoreFile,
    book_id: &str,
    title: &str,
    content: &str,
    tags: &[String],
    pinned: bool,
    source_label: Option<&str>,
    source_kind: &str,
    source_agent: Option<String>,
    forced_id: Option<String>,
  ) -> Result<String, String> {
    let text = notes_codec::encode_note_text(title, content, tags, pinned, source_label);
    if text.chars().count() > notes_codec::NOTE_TEXT_MAX_CHARS {
      return Err(format!(
        "笔记过长：含标题共 {} 字，服务器单条上限 {} 字，请拆分或删减",
        text.chars().count(),
        notes_codec::NOTE_TEXT_MAX_CHARS
      ));
    }
    Self::item_create_locked(store, book_id, &text, source_kind, source_agent, forced_id)
      .ok_or_else(|| "笔记标题和正文不能同时为空".to_string())
  }

  /// 改笔记（整篇重编码）。无变化返回 Ok(false)。
  #[allow(clippy::too_many_arguments)]
  pub(crate) fn note_update_locked(
    store: &mut AccountsStoreFile,
    item_id: &str,
    title: &str,
    content: &str,
    tags: &[String],
    pinned: bool,
    source_label: Option<&str>,
    source_kind: &str,
    source_agent: Option<String>,
  ) -> Result<bool, String> {
    let text = notes_codec::encode_note_text(title, content, tags, pinned, source_label);
    if text.chars().count() > notes_codec::NOTE_TEXT_MAX_CHARS {
      return Err(format!(
        "笔记过长：含标题共 {} 字，服务器单条上限 {} 字，请拆分或删减",
        text.chars().count(),
        notes_codec::NOTE_TEXT_MAX_CHARS
      ));
    }
    Ok(Self::item_update_locked(
      store,
      item_id,
      Some(&text),
      None,
      source_kind,
      source_agent,
    ))
  }

  /// 当前可见笔记视图（同步缓存派生 + 未迁移旧本地笔记）。
  pub(crate) fn derived_notes_locked(store: &AccountsStoreFile) -> Vec<crate::storage::NoteRecord> {
    notes_codec::derived_notes(&store.todo_sync, &store.notes)
  }

  /// 可见笔记范围：本账号笔记 本 + 全局本（不串其他账号）；
  /// 无账号身份时只有全局本（浏览器伴侣 save_note 追加定位用）。
  pub(crate) fn visible_notes_locked(
    store: &AccountsStoreFile,
    actor: &TodoActor,
  ) -> Vec<crate::storage::NoteRecord> {
    let binding_agent = actor
      .account_key
      .as_deref()
      .and_then(|key| Self::bound_agent_name(&store.todo_sync, key));
    let self_book_id = actor.account_key.as_deref().map(note_book_id_for_account);
    Self::derived_notes_locked(store)
      .into_iter()
      .filter(|n| {
        let Some(book_id) = n.book_id.as_deref() else {
          return true;
        };
        if book_id == NOTE_GLOBAL_BOOK_ID {
          return true;
        }
        if self_book_id.as_deref() == Some(book_id) {
          return true;
        }
        store.todo_sync.books.iter().any(|b| {
          b.id == book_id
            && b.kind == "note"
            && (b.is_global
              || actor.account_key.is_some()
                && b.account_key.as_deref() == actor.account_key.as_deref()
              || binding_agent.is_some() && b.owner_agent.as_deref() == binding_agent.as_deref())
        })
      })
      .collect()
  }

  /// 旧本地笔记（store.notes）一次性迁入全局笔记 本：保 id 入 outbox
  /// create_item 推服务器，迁完清空旧表。无存量时为空操作；
  /// 旧 .maam 导入 / 旧设备 WebDAV 同步带入的笔记也走这里收口。
  /// 返回是否发生了迁移。
  pub(crate) fn migrate_legacy_notes_locked(store: &mut AccountsStoreFile) -> bool {
    if store.notes.is_empty() {
      return false;
    }
    let legacy = std::mem::take(&mut store.notes);
    let book_id = Self::ensure_note_book_locked(store, None);
    for note in legacy {
      if note.title.trim().is_empty() && note.content.trim().is_empty() {
        continue;
      }
      let title = if note.title.trim().is_empty() {
        "未命名笔记".to_string()
      } else {
        note.title.clone()
      };
      // 超长旧笔记截正文保标题（迁移不报错丢数据；新编辑有上限提示）。
      let mut content = note.content.clone();
      while notes_codec::encode_note_text(
        &title,
        &content,
        &note.tags,
        note.pinned,
        note.source_label.as_deref(),
      )
      .chars()
      .count()
        > notes_codec::NOTE_TEXT_MAX_CHARS
        && !content.is_empty()
      {
        content = content.chars().take(content.chars().count() / 2).collect();
      }
      let forced_id = if note.id.trim().is_empty() {
        None
      } else {
        Some(note.id.clone())
      };
      let _ = Self::note_create_locked(
        store,
        &book_id,
        &title,
        &content,
        &note.tags,
        note.pinned,
        note.source_label.as_deref(),
        "human",
        None,
        forced_id,
      );
    }
    true
  }

  /// .maam 旧格式 notes 字段导入：并入全局笔记 本（同 id 已有条目跳过，
  /// 服务器/快照条目为准；新条目入 outbox，create_item 服务器幂等）。
  pub(crate) fn import_legacy_notes_locked(
    store: &mut AccountsStoreFile,
    notes: Vec<crate::storage::NoteRecord>,
  ) {
    let fresh: Vec<_> = notes
      .into_iter()
      .filter(|n| {
        !n.id.trim().is_empty()
          && !(n.title.trim().is_empty() && n.content.trim().is_empty())
          && !store.todo_sync.items.iter().any(|i| i.id == n.id)
          && !store.notes.iter().any(|x| x.id == n.id)
      })
      .collect();
    if fresh.is_empty() {
      return;
    }
    store.notes.extend(fresh);
    Self::migrate_legacy_notes_locked(store);
  }

  pub(crate) fn todo_delete_locked(
    store: &mut AccountsStoreFile,
    item_id: &str,
    source_kind: &str,
    source_agent: Option<String>,
  ) -> bool {
    let Some(idx) = store.todo_sync.items.iter().position(|i| i.id == item_id) else {
      return false;
    };
    if store.todo_sync.items[idx].deleted_at.is_some() {
      return false;
    }
    let base_version = store.todo_sync.items[idx].version;
    store.todo_sync.items[idx].deleted_at = Some(local_time_string(now_ms()));
    // 服务器 delete/restore 不递增 version（仅 update 改文本时 +1），
    // 本地不 bump，否则离线 delete→restore→edit 链 base_version 错位冲突。
    let mut op = new_op("delete_item");
    op.book_id = Some(store.todo_sync.items[idx].book_id.clone());
    op.item_id = Some(item_id.to_string());
    op.base_version = Some(base_version);
    op.source_kind = Some(source_kind.to_string());
    op.source_agent = source_agent;
    store.todo_sync.outbox.push(op);
    true
  }

  pub(crate) fn todo_restore_locked(store: &mut AccountsStoreFile, item_id: &str) -> bool {
    let Some(idx) = store.todo_sync.items.iter().position(|i| i.id == item_id) else {
      return false;
    };
    if store.todo_sync.items[idx].deleted_at.is_none() {
      return false;
    }
    let base_version = store.todo_sync.items[idx].version;
    store.todo_sync.items[idx].deleted_at = None;
    // 同 delete：服务器 restore 不递增 version，本地保持对齐。
    let mut op = new_op("restore_item");
    op.book_id = Some(store.todo_sync.items[idx].book_id.clone());
    op.item_id = Some(item_id.to_string());
    op.base_version = Some(base_version);
    op.source_kind = Some("human".to_string());
    store.todo_sync.outbox.push(op);
    true
  }

  pub(crate) fn todo_purge_locked(store: &mut AccountsStoreFile, item_id: &str) -> bool {
    let Some(idx) = store.todo_sync.items.iter().position(|i| i.id == item_id) else {
      return false;
    };
    // 仅回收站内可永久删（与服务器一致）。
    if store.todo_sync.items[idx].deleted_at.is_none() {
      return false;
    }
    let book_id = store.todo_sync.items[idx].book_id.clone();
    let never_synced = store
      .todo_sync
      .outbox
      .iter()
      .any(|op| op.op_type == "create_item" && op.item_id.as_deref() == Some(item_id));
    store.todo_sync.items.remove(idx);
    if never_synced {
      // 还没推到服务器：连同待推操作一起丢弃，不产生 purge。
      store
        .todo_sync
        .outbox
        .retain(|op| op.item_id.as_deref() != Some(item_id));
    } else {
      let mut op = new_op("purge_item");
      op.book_id = Some(book_id);
      op.item_id = Some(item_id.to_string());
      op.source_kind = Some("human".to_string());
      store.todo_sync.outbox.push(op);
    }
    true
  }

  fn todo_reorder_locked(store: &mut AccountsStoreFile, book_id: &str, order: &[String]) {
    for (pos, item_id) in order.iter().enumerate() {
      if let Some(item) = store
        .todo_sync
        .items
        .iter_mut()
        .find(|i| &i.id == item_id && i.book_id == book_id)
      {
        item.sort_milli = (pos as i64 + 1) * 1000;
      }
    }
    let mut op = new_op("reorder");
    op.book_id = Some(book_id.to_string());
    op.order = order.to_vec();
    op.source_kind = Some("human".to_string());
    store.todo_sync.outbox.push(op);
  }


  /// .maam 导入快照合并（待办+笔记）：同 id 条目取 version 大者，不同 id
  /// 并入；本子/绑定同 id 取 rev 大者。待办条目不入 outbox（服务器为准，
  /// 下次同步拉取校正）；笔记条目新并入/版本更高时入 outbox 推服务器
  /// （create_item 幂等、update 带 base_version 冲突保留两行），
  /// 这样离线备份恢复到新设备后笔记能回到服务器，而不是只躺本地缓存。
  pub(crate) fn merge_todo_export_locked(
    store: &mut AccountsStoreFile,
    snapshot: TodoExportSnapshot,
  ) {
    let note_book_ids: Vec<String> = snapshot
      .books
      .iter()
      .filter(|b| b.kind == "note")
      .map(|b| b.id.clone())
      .collect();
    for book in snapshot.books {
      match store.todo_sync.books.iter_mut().find(|b| b.id == book.id) {
        Some(slot) if book.rev > slot.rev => *slot = book,
        Some(_) => {}
        None => {
          let is_note = book.kind == "note";
          store.todo_sync.books.push(book.clone());
          if is_note {
            let mut op = new_op("upsert_book");
            op.book_id = Some(book.id.clone());
            op.title = Some(book.title.clone());
            op.owner_agent = book.owner_agent.clone();
            op.account_key = book.account_key.clone();
            op.is_global = Some(book.is_global);
            op.kind = Some("note".to_string());
            store.todo_sync.outbox.push(op);
          }
        }
      }
    }
    for item in snapshot.items {
      let is_note = note_book_ids.contains(&item.book_id)
        || store
          .todo_sync
          .books
          .iter()
          .any(|b| b.id == item.book_id && b.kind == "note");
      match store.todo_sync.items.iter().position(|i| i.id == item.id) {
        Some(idx) if item.version > store.todo_sync.items[idx].version => {
          let base_version = store.todo_sync.items[idx].version;
          if !is_note {
            // 待办服务器为准，下次拉取校正（不入 outbox）。
            store.todo_sync.items[idx] = item.clone();
            continue;
          }
          // 笔记：本地 version 必须与 outbox 链推完后服务器的 version
          // 对齐，不能照抄快照 version（快照来自另一台设备/旧服务器，
          // 其 version 与本服务器无关，照抄后首次编辑 base_version
          // 错位必冲突）。删除状态变化也要入 outbox：本地改了不推，
          // 服务器游标已越过旧变更、拉不回来，两边静默分叉。
          // 服务器语义：delete/restore 不改 version，update 改文本 +1，
          // 回收站内 update 被拒（须先 restore）。
          let was_deleted = store.todo_sync.items[idx].deleted_at.is_some();
          let text_changed = store.todo_sync.items[idx].text != item.text;
          let now_deleted = item.deleted_at.is_some();
          let mut version = base_version;
          let mut push_op = |store: &mut AccountsStoreFile,
                             op_type: &str,
                             with_text: bool,
                             base: i64| {
            let mut op = new_op(op_type);
            op.book_id = Some(item.book_id.clone());
            op.item_id = Some(item.id.clone());
            if with_text {
              op.text = Some(item.text.clone());
            }
            op.base_version = Some(base);
            op.source_kind = Some(item.source_kind.clone());
            op.source_agent = item.source_agent.clone();
            store.todo_sync.outbox.push(op);
          };
          if was_deleted && !now_deleted {
            push_op(store, "restore_item", false, version);
            if text_changed {
              push_op(store, "update_item", true, version);
              version += 1;
            }
          } else if was_deleted && now_deleted {
            if text_changed {
              // 回收站内不能直接 update：restore→update→delete 链。
              push_op(store, "restore_item", false, version);
              push_op(store, "update_item", true, version);
              version += 1;
              push_op(store, "delete_item", false, version);
            }
          } else if now_deleted {
            if text_changed {
              push_op(store, "update_item", true, version);
              version += 1;
            }
            push_op(store, "delete_item", false, version);
          } else if text_changed {
            push_op(store, "update_item", true, version);
            version += 1;
          }
          let mut merged = item.clone();
          merged.version = version;
          store.todo_sync.items[idx] = merged;
        }
        Some(_) => {}
        None => {
          let mut merged = item.clone();
          if is_note {
            // create 后服务器 version=1（delete 不递增），本地对齐为 1，
            // 不照抄快照 version，否则导入后首次编辑必冲突。
            merged.version = 1;
          }
          store.todo_sync.items.push(merged);
          if is_note {
            let mut op = new_op("create_item");
            op.book_id = Some(item.book_id.clone());
            op.item_id = Some(item.id.clone());
            op.text = Some(item.text.clone());
            op.done = Some(item.done);
            op.sort_milli = Some(item.sort_milli);
            op.source_kind = Some(item.source_kind.clone());
            op.source_agent = item.source_agent.clone();
            store.todo_sync.outbox.push(op);
            if item.deleted_at.is_some() {
              let mut del = new_op("delete_item");
              del.book_id = Some(item.book_id.clone());
              del.item_id = Some(item.id.clone());
              del.base_version = Some(1);
              del.source_kind = Some(item.source_kind.clone());
              del.source_agent = item.source_agent.clone();
              store.todo_sync.outbox.push(del);
            }
          }
        }
      }
    }
    for binding in snapshot.bindings {
      match store
        .todo_sync
        .bindings
        .iter_mut()
        .find(|b| b.account_key == binding.account_key)
      {
        Some(slot) if binding.rev > slot.rev => *slot = binding,
        Some(_) => {}
        None => store.todo_sync.bindings.push(binding),
      }
    }
  }

  // ---------- 前端命令 ----------

  pub async fn todo_set_hub_config(
    self: &Arc<Self>,
    app: &AppHandle,
    raw_url: &str,
    raw_token: &str,
  ) -> Result<ManagerSnapshot, String> {
    let url = normalize_hub_url(raw_url)?;
    let token = normalize_hub_token(raw_token);
    if url.is_empty() != token.is_empty() {
      return Err("资源中心地址与令牌需同时填写（或同时清空停用）".to_string());
    }
    let snap = {
      let mut locked = self.inner.lock().await;
      if locked.store.settings.resource_hub_url != url {
        // 换了中心：旧游标作废，缓存/outbox 保留，下次全量拉取校正。
        locked.store.todo_sync.server_rev = 0;
        locked.store.todo_sync.last_read_rev = 0;
      }
      locked.store.settings.resource_hub_url = url;
      locked.store.settings.resource_hub_token = token;
      locked.store.todo_sync.last_error = None;
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_test_hub(&self, raw_url: &str, raw_token: &str) -> Result<String, String> {
    let (saved_url, saved_token) = {
      let locked = self.inner.lock().await;
      (
        locked.store.settings.resource_hub_url.clone(),
        locked.store.settings.resource_hub_token.clone(),
      )
    };
    let url = {
      let u = normalize_hub_url(raw_url)?;
      if u.is_empty() {
        saved_url
      } else {
        u
      }
    };
    let token = {
      let t = normalize_hub_token(raw_token);
      if t.is_empty() {
        saved_token
      } else {
        t
      }
    };
    if url.is_empty() || token.is_empty() {
      return Err("请先填写资源中心地址与身份令牌".to_string());
    }
    let body = Self::hub_request(&url, &token, "GET", "/api/whoami", None).await?;
    Ok(Self::identity_label(&body))
  }

  fn identity_label(body: &Value) -> String {
    let inner = body.get("data").unwrap_or(body);
    let name = v_str(inner, &["identity", "name", "agent_name", "agentName", "id", "username"]);
    let display = v_str(inner, &["display_name", "displayName"]);
    let role = v_str(inner, &["role"]);
    let mut parts: Vec<String> = Vec::new();
    if let Some(display) = display {
      parts.push(display);
    }
    if let Some(name) = name {
      if !parts.contains(&name) {
        parts.push(name);
      }
    }
    if let Some(role) = role {
      parts.push(format!("role={role}"));
    }
    if let Some(notes) = inner
      .get("notes_enabled")
      .or_else(|| inner.get("notesEnabled"))
    {
      let enabled = notes.as_bool().unwrap_or_else(|| notes.as_i64().unwrap_or(0) != 0);
      parts.push(if enabled {
        "笔记权限已开".to_string()
      } else {
        "笔记权限未开（去资源中心 /agents 页开启）".to_string()
      });
    }
    if parts.is_empty() {
      let raw = inner.to_string();
      format!("已连接：{}", raw.chars().take(120).collect::<String>())
    } else {
      format!("已连接：{}", parts.join(" · "))
    }
  }

  pub async fn todo_sync_now_cmd(
    self: &Arc<Self>,
    app: &AppHandle,
  ) -> Result<ManagerSnapshot, String> {
    self.todo_sync_once(app).await;
    Ok(self.get_snapshot().await)
  }

  pub async fn todo_open_book(
    self: &Arc<Self>,
    app: &AppHandle,
    account_key: Option<String>,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      let before = locked.store.todo_sync.outbox.len();
      Self::ensure_todo_book_locked(&mut locked.store, account_key.as_deref());
      if locked.store.todo_sync.outbox.len() != before {
        locked.persist_metadata()?;
        self.mark_todo_dirty();
      }
      Self::snapshot_from_locked(&locked)
    };
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  /// 打开笔记本（全局/账号）：本地没建过则建 kind=note 本子入 outbox。
  pub async fn note_open_book(
    self: &Arc<Self>,
    app: &AppHandle,
    account_key: Option<String>,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      let before = locked.store.todo_sync.outbox.len();
      Self::ensure_note_book_locked(&mut locked.store, account_key.as_deref());
      if locked.store.todo_sync.outbox.len() != before {
        locked.persist_metadata()?;
        self.mark_todo_dirty();
      }
      Self::snapshot_from_locked(&locked)
    };
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_add_item(
    self: &Arc<Self>,
    app: &AppHandle,
    book_id: &str,
    text: &str,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      if !locked.store.todo_sync.books.iter().any(|b| b.id == book_id) {
        return Err("待办本不存在".to_string());
      }
      if Self::todo_add_locked(&mut locked.store, book_id, text, "human", None).is_none() {
        return Err("待办内容不能为空".to_string());
      }
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_update_item(
    self: &Arc<Self>,
    app: &AppHandle,
    item_id: &str,
    text: Option<String>,
    done: Option<bool>,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      if !Self::todo_update_locked(
        &mut locked.store,
        item_id,
        text.as_deref(),
        done,
        "human",
        None,
      ) {
        return Err("待办条目不存在或无变化".to_string());
      }
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_delete_item(
    self: &Arc<Self>,
    app: &AppHandle,
    item_id: &str,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      if !Self::todo_delete_locked(&mut locked.store, item_id, "human", None) {
        return Err("待办条目不存在或已在回收站".to_string());
      }
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_restore_item(
    self: &Arc<Self>,
    app: &AppHandle,
    item_id: &str,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      if !Self::todo_restore_locked(&mut locked.store, item_id) {
        return Err("回收站条目不存在".to_string());
      }
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_purge_item(
    self: &Arc<Self>,
    app: &AppHandle,
    item_id: &str,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      if !Self::todo_purge_locked(&mut locked.store, item_id) {
        return Err("仅回收站内条目可永久删除".to_string());
      }
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_reorder(
    self: &Arc<Self>,
    app: &AppHandle,
    book_id: &str,
    order: Vec<String>,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      Self::todo_reorder_locked(&mut locked.store, book_id, &order);
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_bind_account(
    self: &Arc<Self>,
    app: &AppHandle,
    account_key: &str,
    agent_name: &str,
  ) -> Result<ManagerSnapshot, String> {
    let agent_name = agent_name.trim().to_string();
    if agent_name.is_empty() {
      return Err("请选择要绑定的 agent".to_string());
    }
    let snap = {
      let mut locked = self.inner.lock().await;
      let alias = locked
        .store
        .accounts
        .iter()
        .find(|a| format!("{}:{}", a.provider_id.as_str(), a.uuid) == account_key)
        .map(|a| a.alias.clone())
        .ok_or_else(|| "账号不存在".to_string())?;
      let prev_rev = locked
        .store
        .todo_sync
        .bindings
        .iter()
        .find(|b| b.account_key == account_key)
        .map(|b| b.rev)
        .unwrap_or(0);
      upsert_binding(
        &mut locked.store.todo_sync,
        TodoBinding {
          account_key: account_key.to_string(),
          agent_name: agent_name.clone(),
          display_name: Some(alias.clone()),
          rev: prev_rev,
        },
      );
      let mut op = new_op("bind_agent");
      op.account_key = Some(account_key.to_string());
      op.agent_name = Some(agent_name);
      op.display_name = Some(alias);
      locked.store.todo_sync.outbox.push(op);
      // 绑定后确保待办本/笔记本 owner_agent 跟上。
      Self::ensure_todo_book_locked(&mut locked.store, Some(account_key));
      Self::ensure_note_book_locked(&mut locked.store, Some(account_key));
      locked.persist_metadata()?;
      Self::snapshot_from_locked(&locked)
    };
    self.mark_todo_dirty();
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  pub async fn todo_mark_read(
    self: &Arc<Self>,
    app: &AppHandle,
    kind: Option<String>,
  ) -> Result<ManagerSnapshot, String> {
    let snap = {
      let mut locked = self.inner.lock().await;
      let rev = locked.store.todo_sync.server_rev;
      let cursor = if kind.as_deref() == Some("note") {
        &mut locked.store.todo_sync.note_last_read_rev
      } else {
        &mut locked.store.todo_sync.last_read_rev
      };
      if *cursor != rev {
        *cursor = rev;
        locked.persist_metadata()?;
      }
      Self::snapshot_from_locked(&locked)
    };
    self.emit_snapshot(app, &snap);
    Ok(snap)
  }

  // ---------- 同步引擎 ----------

  /// 后台循环：启动拉取一次；本地变更（dirty）2s 内推送；否则 30s 轮询增量。
  pub async fn run_todo_sync_loop(self: Arc<Self>, app: AppHandle) {
    let mut last_poll_ms = 0u64;
    loop {
      let dirty = self.todo_sync_dirty.swap(false, Ordering::SeqCst);
      let now = now_ms();
      if dirty || now.saturating_sub(last_poll_ms) >= 30_000 {
        last_poll_ms = now;
        self.todo_sync_once(&app).await;
      }
      tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    }
  }

  async fn hub_request(
    base: &str,
    token: &str,
    method: &str,
    path: &str,
    body: Option<Value>,
  ) -> Result<Value, String> {
    // 必须用 platform builder（webpki roots），Android 裸 builder 证书验证失败。
    let client = platform::new_reqwest_client_builder()
      .timeout(std::time::Duration::from_secs(10))
      .build()
      .map_err(|e| format!("创建 HTTP 客户端失败: {}", Self::error_chain(&e)))?;
    let url = format!("{base}{path}");
    let mut req = match method {
      "POST" => client.post(&url),
      _ => client.get(&url),
    };
    req = req.header("X-Token", token);
    if let Some(body) = body {
      req = req.json(&body);
    }
    let resp = req
      .send()
      .await
      .map_err(|e| format!("请求资源中心失败: {}", Self::error_chain(&e)))?;
    let status = resp.status();
    let raw = resp
      .text()
      .await
      .map_err(|e| format!("读取资源中心响应失败 (HTTP {status}): {}", Self::error_chain(&e)))?;
    if !status.is_success() {
      let snippet: String = raw.chars().take(200).collect();
      return Err(format!("资源中心返回 HTTP {status}：{snippet}"));
    }
    if raw.trim().is_empty() {
      return Ok(json!({}));
    }
    serde_json::from_str(&raw).map_err(|e| {
      let snippet: String = raw.chars().take(200).collect();
      format!("解析资源中心响应失败：{e}，响应开头：{snippet}")
    })
  }

  fn push_op_json(op: &TodoOp) -> Value {
    let mut map = serde_json::Map::new();
    map.insert("op_id".to_string(), json!(op.op_id));
    map.insert("type".to_string(), json!(op.op_type));
    if let Some(v) = &op.book_id {
      map.insert("book_id".to_string(), json!(v));
    }
    if let Some(v) = &op.item_id {
      map.insert("item_id".to_string(), json!(v));
    }
    if let Some(v) = &op.text {
      map.insert("text".to_string(), json!(v));
    }
    if let Some(v) = op.done {
      map.insert("done".to_string(), json!(v));
    }
    if let Some(v) = op.sort_milli {
      map.insert("sort".to_string(), json!(v as f64 / 1000.0));
    }
    if let Some(v) = op.base_version {
      map.insert("base_version".to_string(), json!(v));
    }
    if let Some(v) = &op.source_kind {
      map.insert("source_kind".to_string(), json!(v));
    }
    if let Some(v) = &op.source_agent {
      map.insert("source_agent".to_string(), json!(v));
    }
    if let Some(v) = &op.title {
      map.insert("title".to_string(), json!(v));
    }
    if let Some(v) = &op.owner_agent {
      map.insert("owner_agent".to_string(), json!(v));
    }
    if let Some(v) = &op.account_key {
      map.insert("account_key".to_string(), json!(v));
    }
    if let Some(v) = op.is_global {
      map.insert("is_global".to_string(), json!(v));
    }
    if let Some(v) = &op.kind {
      map.insert("kind".to_string(), json!(v));
    }
    if !op.order.is_empty() {
      map.insert("order".to_string(), json!(op.order));
    }
    Value::Object(map)
  }

  /// 一轮同步：先推 outbox（顺序执行，push 类批量、bind/rename 单发），
  /// 再增量拉取。未配置中心时直接返回（本地缓存照常可用）。
  pub async fn todo_sync_once(self: &Arc<Self>, app: &AppHandle) {
    let _guard = self.todo_sync_lock.lock().await;
    // 旧本地笔记一次性迁入全局笔记 本（无存量为空操作；未配置中心也先迁
    // 本地缓存+outbox，配置后自动推）。
    {
      let mut locked = self.inner.lock().await;
      if Self::migrate_legacy_notes_locked(&mut locked.store) {
        let _ = locked.persist_metadata();
      }
    }
    let (base, token) = {
      let locked = self.inner.lock().await;
      (
        locked.store.settings.resource_hub_url.clone(),
        locked.store.settings.resource_hub_token.clone(),
      )
    };
    if base.trim().is_empty() || token.trim().is_empty() {
      return;
    }
    let before = {
      let locked = self.inner.lock().await;
      (
        locked.store.todo_sync.clone(),
        locked
          .store
          .accounts
          .iter()
          .map(|a| (format!("{}:{}", a.provider_id.as_str(), a.uuid), a.alias.clone()))
          .collect::<HashMap<_, _>>(),
      )
    };
    let mut error: Option<String> = None;

    // 1) 推 outbox
    loop {
      let next_ops: Vec<TodoOp> = {
        let locked = self.inner.lock().await;
        locked.store.todo_sync.outbox.clone()
      };
      if next_ops.is_empty() {
        break;
      }
      let first = &next_ops[0];
      if first.op_type == "bind_agent" || first.op_type == "rename_agent" {
        let (path, body) = if first.op_type == "bind_agent" {
          (
            "/api/notes/bindings",
            json!({
              "account_key": first.account_key,
              "agent_name": first.agent_name,
              "display_name": first.display_name,
            }),
          )
        } else {
          (
            "/api/notes/rename",
            json!({
              "agent_name": first.agent_name,
              "display_name": first.display_name,
            }),
          )
        };
        match Self::hub_request(&base, &token, "POST", path, Some(body)).await {
          Ok(_) => {
            let mut locked = self.inner.lock().await;
            locked
              .store
              .todo_sync
              .outbox
              .retain(|op| op.op_id != first.op_id);
          }
          Err(e) => {
            // 4xx 是配置/权限问题，丢弃防死循环；网络/5xx 保留待重试。
            if e.contains("HTTP 4") {
              let mut locked = self.inner.lock().await;
              locked
                .store
                .todo_sync
                .outbox
                .retain(|op| op.op_id != first.op_id);
              error = Some(e);
            } else {
              error = Some(e);
              break;
            }
          }
        }
        continue;
      }
      // 连续的 push 类 op 一批发出
      let batch: Vec<TodoOp> = next_ops
        .iter()
        .take_while(|op| op.op_type != "bind_agent" && op.op_type != "rename_agent")
        .cloned()
        .collect();
      let body = json!({ "ops": batch.iter().map(Self::push_op_json).collect::<Vec<_>>() });
      match Self::hub_request(&base, &token, "POST", "/api/notes/push", Some(body)).await {
        Ok(resp) => {
          let inner = resp.get("data").unwrap_or(&resp);
          let mut status_by_op: HashMap<String, String> = HashMap::new();
          // 服务器回填条目：create 幂等已存在/conflict 原行等场景
          // 不产生新变更事件，拉取校正不到，必须用结果里的 item
          // 对齐本地 version/text，否则下次编辑 base_version 错位。
          let mut server_items: Vec<TodoItem> = Vec::new();
          if let Some(results) = inner.get("results").and_then(|v| v.as_array()) {
            for r in results {
              if let (Some(op_id), Some(status)) =
                (v_str(r, &["op_id", "opId"]), v_str(r, &["status"]))
              {
                status_by_op.insert(op_id, status);
              }
              if let Some(item) = r.get("item").and_then(parse_item) {
                server_items.push(item);
              }
            }
          }
          let mut locked = self.inner.lock().await;
          for op in &batch {
            match status_by_op.get(&op.op_id).map(|s| s.as_str()) {
              // 无 results 明细时整批视为成功；conflict 服务器已生成冲突行，
              // 拉取即可见，本地 op 完成使命。
              None | Some("ok") | Some("conflict") => {
                locked
                  .store
                  .todo_sync
                  .outbox
                  .retain(|o| o.op_id != op.op_id);
              }
              Some(other) => {
                // forbidden/error：丢弃防阻塞整队，错误回显到待办页。
                locked
                  .store
                  .todo_sync
                  .outbox
                  .retain(|o| o.op_id != op.op_id);
                error = Some(format!("待办推送被拒绝（{other}）：{}", op.op_type));
              }
            }
          }
          // 回填服务器条目对齐本地（同条目还有待推 op 时跳过，
          // 等那批推完再校正，避免盖掉未推的本地改动）。同一条目
          // 一批多个结果取最后一个（链式 op 的最终状态）。
          for item in server_items {
            let still_pending = locked
              .store
              .todo_sync
              .outbox
              .iter()
              .any(|op| op.item_id.as_deref() == Some(item.id.as_str()));
            if !still_pending {
              upsert_item(&mut locked.store.todo_sync, item);
            }
          }
          if let Some(rev) = inner.get("server_rev").and_then(|v| v.as_i64()) {
            // 不直接推进游标：push 产生的变更也要拉回来校正本地 version/rev，
            // 游标只由 sync 拉取推进。此处仅记录以备调试。
            let _ = rev;
          }
        }
        Err(e) => {
          error = Some(e);
          break;
        }
      }
    }

    // 2) 拉取增量（推失败多为离线，拉取同样会失败，直接收尾保留 outbox）
    if error.is_none() {
      let since = {
        let locked = self.inner.lock().await;
        locked.store.todo_sync.server_rev
      };
      let path = format!("/api/notes/sync?since={since}");
      match Self::hub_request(&base, &token, "GET", &path, None).await {
        Ok(resp) => {
          let mut locked = self.inner.lock().await;
          Self::apply_sync_response_locked(&mut locked.store, &resp, since);
        }
        Err(e) => error = Some(e),
      }
      // agents 列表单独刷新（绑定界面/来源标注用；失败不阻断同步结果）
      if error.is_none() {
        if let Ok(resp) =
          Self::hub_request(&base, &token, "GET", "/api/notes/agents", None).await
        {
          let inner = resp.get("data").cloned().unwrap_or(resp);
          let list = inner
            .as_array()
            .cloned()
            .or_else(|| inner.get("agents").and_then(|v| v.as_array()).cloned())
            .unwrap_or_default();
          if !list.is_empty() {
            let mut locked = self.inner.lock().await;
            for raw in &list {
              if let Some(agent) = parse_agent(raw) {
                upsert_agent(&mut locked.store.todo_sync, agent);
              }
            }
          }
        }
        // whoami 身份（设置页展示；失败忽略）
        if let Ok(resp) = Self::hub_request(&base, &token, "GET", "/api/whoami", None).await {
          let label = Self::identity_label(&resp);
          let mut locked = self.inner.lock().await;
          locked.store.todo_sync.identity = Some(label);
        }
      }
    }

    // 3) 收尾：错误/时间落盘，变化才 emit（避免 30s 轮询打断输入焦点）
    let snap_opt = {
      let mut locked = self.inner.lock().await;
      locked.store.todo_sync.last_error = error;
      locked.store.todo_sync.last_sync_ms = now_ms();
      let after_aliases: HashMap<_, _> = locked
        .store
        .accounts
        .iter()
        .map(|a| (format!("{}:{}", a.provider_id.as_str(), a.uuid), a.alias.clone()))
        .collect();
      let mut after = locked.store.todo_sync.clone();
      let mut before_state = before.0.clone();
      // last_sync_ms 每轮都变，不计入变化判定
      after.last_sync_ms = 0;
      before_state.last_sync_ms = 0;
      let changed = after != before_state || after_aliases != before.1;
      if changed {
        if let Err(e) = locked.persist_metadata() {
          locked.store.todo_sync.last_error = Some(e);
        }
        Some(Self::snapshot_from_locked(&locked))
      } else {
        None
      }
    };
    if let Some(snap) = snap_opt {
      self.emit_snapshot(app, &snap);
    }
  }

  fn apply_sync_response_locked(store: &mut AccountsStoreFile, resp: &Value, since: i64) {
    let inner = resp.get("data").unwrap_or(resp);
    let old_bindings: HashMap<String, Option<String>> = store
      .todo_sync
      .bindings
      .iter()
      .map(|b| (b.account_key.clone(), b.display_name.clone()))
      .collect();
    let pending_rename_agents: Vec<String> = store
      .todo_sync
      .outbox
      .iter()
      .filter(|op| op.op_type == "rename_agent")
      .filter_map(|op| op.agent_name.clone())
      .collect();

    // 同步进行中本地又改了的条目（outbox 有待推 op）不被旧快照覆盖，
    // 等推送成功后下一轮拉取校正。
    let pending_item_ids: Vec<String> = store
      .todo_sync
      .outbox
      .iter()
      .filter_map(|op| op.item_id.clone())
      .collect();
    let apply_entities = |store: &mut AccountsStoreFile, inner: &Value| {
      if let Some(books) = inner.get("books").and_then(|v| v.as_array()) {
        for raw in books {
          if let Some(book) = parse_book(raw) {
            upsert_book(&mut store.todo_sync, book);
          }
        }
      }
      if let Some(items) = inner.get("items").and_then(|v| v.as_array()) {
        for raw in items {
          if let Some(item) = parse_item(raw) {
            if !pending_item_ids.contains(&item.id) {
              upsert_item(&mut store.todo_sync, item);
            }
          }
        }
      }
      if let Some(bindings) = inner.get("bindings").and_then(|v| v.as_array()) {
        for raw in bindings {
          if let Some(binding) = parse_binding(raw) {
            upsert_binding(&mut store.todo_sync, binding);
          }
        }
      }
      if let Some(agents) = inner.get("agents").and_then(|v| v.as_array()) {
        for raw in agents {
          if let Some(agent) = parse_agent(raw) {
            upsert_agent(&mut store.todo_sync, agent);
          }
        }
      }
    };

    if let Some(changes) = inner.get("changes").and_then(|v| v.as_array()) {
      for change in changes {
        let entity = v_str(change, &["entity"]).unwrap_or_default();
        let op = v_str(change, &["op"]).unwrap_or_default();
        let entity_id = v_str(change, &["entity_id", "entityId"]);
        let payload_raw = change.get("payload").cloned().unwrap_or(Value::Null);
        let payload = match &payload_raw {
          Value::String(s) => serde_json::from_str::<Value>(s).unwrap_or(Value::Null),
          other => other.clone(),
        };
        match entity.as_str() {
          "book" => {
            if let Some(book) = parse_book(&payload) {
              upsert_book(&mut store.todo_sync, book);
            }
          }
          "item" => {
            if op.contains("purge") {
              if let Some(id) = entity_id.or_else(|| v_str(&payload, &["id"])) {
                store.todo_sync.items.retain(|i| i.id != id);
              }
            } else if let Some(item) = parse_item(&payload) {
              if !pending_item_ids.contains(&item.id) {
                upsert_item(&mut store.todo_sync, item);
              }
            }
          }
          "binding" => {
            if let Some(binding) = parse_binding(&payload) {
              upsert_binding(&mut store.todo_sync, binding);
            }
          }
          "agent" => {
            if let Some(agent) = parse_agent(&payload) {
              upsert_agent(&mut store.todo_sync, agent);
            }
          }
          _ => {}
        }
      }
    } else {
      apply_entities(store, inner);
    }

    if let Some(rev) = inner
      .get("server_rev")
      .or_else(|| inner.get("serverRev"))
      .and_then(|v| v.as_i64())
    {
      if rev >= since {
        store.todo_sync.server_rev = rev;
      }
    }

    // 显示名双向同步（中心→叠号）：binding.display_name 相对本地旧值变化、
    // 且本地没有待推 rename 时，更新账号别名。首次绑定时 display_name
    // 就是当时别名，不会误改；本地改名走 rename_agent op 推中心。
    let bindings_snapshot = store.todo_sync.bindings.clone();
    for binding in bindings_snapshot {
      let Some(display) = binding.display_name.clone().filter(|s| !s.trim().is_empty()) else {
        continue;
      };
      if pending_rename_agents.contains(&binding.agent_name) {
        continue;
      }
      let old = old_bindings.get(&binding.account_key).cloned().flatten();
      if old.as_deref() == Some(display.as_str()) {
        continue;
      }
      if let Some(account) = store.accounts.iter_mut().find(|a| {
        format!("{}:{}", a.provider_id.as_str(), a.uuid) == binding.account_key
      }) {
        if account.alias != display {
          account.alias = display;
          account.auto_alias = false;
        }
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn local_mutations_enqueue_outbox_and_version_chain() {
    let mut store = AccountsStoreFile::default();
    let book_id = SessionManager::ensure_todo_book_locked(&mut store, Some("muse:u1"));
    assert_eq!(book_id, "todo:muse:u1");
    // 重复 ensure 不重复入队
    SessionManager::ensure_todo_book_locked(&mut store, Some("muse:u1"));
    assert_eq!(store.todo_sync.outbox.len(), 1);
    assert_eq!(store.todo_sync.outbox[0].op_type, "upsert_book");

    let item_id =
      SessionManager::todo_add_locked(&mut store, &book_id, "写周报", "human", None).unwrap();
    assert_eq!(store.todo_sync.outbox.len(), 2);
    assert_eq!(store.todo_sync.outbox[1].op_type, "create_item");

    assert!(SessionManager::todo_update_locked(
      &mut store,
      &item_id,
      Some("写周报 v2"),
      None,
      "ai",
      Some("muse-1".to_string())
    ));
    let item = &store.todo_sync.items[0];
    assert_eq!(item.version, 2);
    assert_eq!(item.prev_text.as_deref(), Some("写周报"));
    assert_eq!(item.prev_source_kind.as_deref(), Some("human"));
    let op = store.todo_sync.outbox.last().unwrap();
    assert_eq!(op.op_type, "update_item");
    assert_eq!(op.base_version, Some(1));

    assert!(SessionManager::todo_delete_locked(&mut store, &item_id, "human", None));
    assert!(store.todo_sync.items[0].deleted_at.is_some());
    assert!(SessionManager::todo_restore_locked(&mut store, &item_id));
    assert!(store.todo_sync.items[0].deleted_at.is_none());
    assert!(SessionManager::todo_delete_locked(&mut store, &item_id, "human", None));
    // 未同步条目永久删：连 outbox 一起清，不产生 purge op
    assert!(SessionManager::todo_purge_locked(&mut store, &item_id));
    assert!(store.todo_sync.items.is_empty());
    assert!(store
      .todo_sync
      .outbox
      .iter()
      .all(|op| op.item_id.as_deref() != Some(item_id.as_str())));
  }

  #[test]
  fn apply_sync_snapshot_and_changes_and_rename_down() {
    let mut store = AccountsStoreFile::default();
    store.accounts.push(AccountRecord {
      provider_id: ProviderId::muse(),
      uuid: "00000000-0000-4000-8000-000000000001".to_string(),
      alias: "旧名".to_string(),
      created_at_ms: 1,
      auto_alias: false,
      proxy_url: None,
      proxy_via_relay: false,
      proxy_relay_url: None,
      proxy_skip_system_proxy: false,
      proxy_pool_id: None,
      proxy_pool_node_id: None,
      proxy_session_nonce: None,
      timezone: None,
      avatar_url: None,
      custom_avatar_url: None,
      login_email: None,
      account_note: None,
      quota_text: None,
      quota_percent: None,
      quota_detail: None,
      auth_state: AuthState::Unknown,
      auth_updated_at_ms: 0,
      cookie_expires_at_ms: None,
      cookie_session_only: false,
      lightweight_chat: false,
      keep_alive_level: Default::default(),
      cue_agents: Vec::new(),
      active_cue_agent_uid: None,
    });
    let key = "muse:00000000-0000-4000-8000-000000000001";
    // 先本地绑定（display_name=旧名）
    store.todo_sync.bindings.push(TodoBinding {
      account_key: key.to_string(),
      agent_name: "muse-1".to_string(),
      display_name: Some("旧名".to_string()),
      rev: 1,
    });
    let snapshot = json!({
      "books": [{"id": "global-todo", "kind": "todo", "title": "全局待办", "is_global": 1, "rev": 3}],
      "items": [{"id": "it1", "book_id": "global-todo", "text": "服务器条目", "done": 0,
                 "sort": 1.5, "source_kind": "ai", "source_agent": "muse-1", "version": 2,
                 "prev_text": "原文", "prev_source_kind": "human", "rev": 3}],
      "bindings": [{"account_key": key, "agent_name": "muse-1", "display_name": "新名", "rev": 4}],
      "agents": [{"name": "muse-1", "display_name": "新名", "role": "agent"}],
      "server_rev": 4
    });
    SessionManager::apply_sync_response_locked(&mut store, &snapshot, 0);
    assert_eq!(store.todo_sync.server_rev, 4);
    assert_eq!(store.todo_sync.items[0].sort_milli, 1500);
    assert_eq!(store.todo_sync.items[0].prev_text.as_deref(), Some("原文"));
    // 中心改名拉回更新别名
    assert_eq!(store.accounts[0].alias, "新名");

    // 增量变更：purge 删除条目
    let changes = json!({
      "changes": [{"rev": 5, "entity": "item", "entity_id": "it1", "book_id": "global-todo",
                   "op": "purge_item", "payload": {"id": "it1"}, "actor": "muse-1"}],
      "server_rev": 5
    });
    SessionManager::apply_sync_response_locked(&mut store, &changes, 4);
    assert!(store.todo_sync.items.is_empty());
    assert_eq!(store.todo_sync.server_rev, 5);
  }

  #[test]
  fn merge_export_takes_higher_version() {
    let mut store = AccountsStoreFile::default();
    store.todo_sync.items.push(TodoItem {
      id: "a".to_string(),
      book_id: "global-todo".to_string(),
      text: "本地新".to_string(),
      version: 3,
      ..Default::default()
    });
    let snapshot = TodoExportSnapshot {
      books: Vec::new(),
      items: vec![
        TodoItem {
          id: "a".to_string(),
          book_id: "global-todo".to_string(),
          text: "导入旧".to_string(),
          version: 2,
          ..Default::default()
        },
        TodoItem {
          id: "b".to_string(),
          book_id: "global-todo".to_string(),
          text: "导入独有".to_string(),
          version: 1,
          ..Default::default()
        },
      ],
      bindings: Vec::new(),
    };
    SessionManager::merge_todo_export_locked(&mut store, snapshot);
    assert_eq!(store.todo_sync.items.len(), 2);
    assert_eq!(store.todo_sync.items[0].text, "本地新");
  }


  #[test]
  fn note_book_create_update_delete_enqueue_outbox() {
    let mut store = AccountsStoreFile::default();
    let book_id = SessionManager::ensure_note_book_locked(&mut store, Some("muse:u1"));
    assert_eq!(book_id, "note:muse:u1");
    assert_eq!(store.todo_sync.books[0].kind, "note");
    assert_eq!(store.todo_sync.outbox[0].kind.as_deref(), Some("note"));

    let note_id = SessionManager::note_create_locked(
      &mut store,
      &book_id,
      "标题",
      "# 正文\n\n内容",
      &["标签".to_string()],
      true,
      None,
      "human",
      None,
      None,
    )
    .unwrap();
    let derived = SessionManager::derived_notes_locked(&store);
    assert_eq!(derived.len(), 1);
    assert_eq!(derived[0].title, "标题");
    assert_eq!(derived[0].content, "# 正文\n\n内容");
    assert!(derived[0].pinned);
    // outbox text 为编码后 MD（首行标题）
    let create_op = store.todo_sync.outbox.last().unwrap();
    assert!(create_op.text.as_deref().unwrap().starts_with("# 标题\n"));

    assert!(SessionManager::note_update_locked(
      &mut store,
      &note_id,
      "标题2",
      "新正文",
      &[],
      false,
      None,
      "human",
      None,
    )
    .unwrap());
    let item = store.todo_sync.items.iter().find(|i| i.id == note_id).unwrap();
    assert_eq!(item.version, 2);
    assert!(item.prev_text.as_deref().unwrap().contains("内容"));
    assert_eq!(store.todo_sync.outbox.last().unwrap().base_version, Some(1));

    // 超长报错不截断
    let long = "字".repeat(notes_codec::NOTE_TEXT_MAX_CHARS);
    assert!(SessionManager::note_create_locked(
      &mut store, &book_id, "长", &long, &[], false, None, "human", None, None,
    )
    .is_err());

    assert!(SessionManager::todo_delete_locked(&mut store, &note_id, "human", None));
    assert!(SessionManager::derived_notes_locked(&store).is_empty());
    assert!(SessionManager::todo_restore_locked(&mut store, &note_id));
    assert_eq!(SessionManager::derived_notes_locked(&store).len(), 1);
  }

  #[test]
  fn legacy_notes_migrate_and_import_merge_enqueue() {
    let mut store = AccountsStoreFile::default();
    store.notes.push(crate::storage::NoteRecord {
      id: "legacy-1".to_string(),
      title: "旧笔记".to_string(),
      content: "旧正文".to_string(),
      tags: Vec::new(),
      pinned: false,
      source_label: None,
      created_at_ms: 1,
      updated_at_ms: 2,
      book_id: None,
      source_kind: None,
      source_agent: None,
      conflict_of: None,
      rev: 0,
    });
    assert!(SessionManager::migrate_legacy_notes_locked(&mut store));
    assert!(store.notes.is_empty());
    let derived = SessionManager::derived_notes_locked(&store);
    assert_eq!(derived.len(), 1);
    assert_eq!(derived[0].id, "legacy-1");
    assert_eq!(derived[0].book_id.as_deref(), Some("global-note"));
    assert!(!SessionManager::migrate_legacy_notes_locked(&mut store));

    // .maam 笔记快照导入空设备：并入并入 outbox 推服务器
    let mut fresh = AccountsStoreFile::default();
    let snapshot = TodoExportSnapshot {
      books: vec![TodoBook {
        id: "global-note".to_string(),
        kind: "note".to_string(),
        title: "全局笔记".to_string(),
        owner_agent: None,
        account_key: None,
        is_global: true,
        rev: 5,
      }],
      items: vec![TodoItem {
        id: "n-imported".to_string(),
        book_id: "global-note".to_string(),
        text: "# 导入笔记\n\n正文".to_string(),
        version: 3,
        ..Default::default()
      }],
      bindings: Vec::new(),
    };
    SessionManager::merge_todo_export_locked(&mut fresh, snapshot);
    assert_eq!(SessionManager::derived_notes_locked(&fresh).len(), 1);
    assert!(fresh
      .todo_sync
      .outbox
      .iter()
      .any(|op| op.op_type == "upsert_book" && op.kind.as_deref() == Some("note")));
    assert!(fresh
      .todo_sync
      .outbox
      .iter()
      .any(|op| op.op_type == "create_item" && op.item_id.as_deref() == Some("n-imported")));
  }

  #[test]
  fn sync_pull_note_item_shows_in_derived() {
    let mut store = AccountsStoreFile::default();
    let snapshot = json!({
      "books": [
        {"id": "global-note", "kind": "note", "title": "全局笔记", "is_global": 1, "rev": 2},
        {"id": "global-todo", "kind": "todo", "title": "全局待办", "is_global": 1, "rev": 2}
      ],
      "items": [
        {"id": "srv-note", "book_id": "global-note",
         "text": "# 服务器笔记\n<!-- diehao-note {\"tags\":[\"同步\"]} -->\n\n正文",
         "done": 0, "sort": 1.0, "source_kind": "ai", "source_agent": "muse-1",
         "version": 1, "rev": 2, "created": "2026-12-21 22:00:00",
         "updated": "2026-12-21 22:00:00"},
        {"id": "srv-todo", "book_id": "global-todo", "text": "待办条目",
         "done": 0, "sort": 1.0, "source_kind": "human", "version": 1, "rev": 2}
      ],
      "bindings": [],
      "agents": [],
      "server_rev": 2
    });
    SessionManager::apply_sync_response_locked(&mut store, &snapshot, 0);
    let derived = SessionManager::derived_notes_locked(&store);
    assert_eq!(derived.len(), 1);
    assert_eq!(derived[0].title, "服务器笔记");
    assert_eq!(derived[0].tags, vec!["同步".to_string()]);
    assert_eq!(derived[0].source_kind.as_deref(), Some("ai"));
    assert!(derived[0].updated_at_ms > 0);
  }

  fn note_snapshot(items: Vec<TodoItem>) -> TodoExportSnapshot {
    TodoExportSnapshot {
      books: vec![TodoBook {
        id: "global-note".to_string(),
        kind: "note".to_string(),
        title: "全局笔记".to_string(),
        owner_agent: None,
        account_key: None,
        is_global: true,
        rev: 5,
      }],
      items,
      bindings: Vec::new(),
    }
  }

  #[test]
  fn maam_import_note_version_aligns_with_server() {
    // 新并入：快照 version=7，create 后服务器 version=1，本地对齐 1，
    // 导入后首次编辑 base_version=1 不冲突。
    let mut store = AccountsStoreFile::default();
    SessionManager::merge_todo_export_locked(
      &mut store,
      note_snapshot(vec![TodoItem {
        id: "n1".to_string(),
        book_id: "global-note".to_string(),
        text: "# 导入\n\n正文".to_string(),
        version: 7,
        ..Default::default()
      }]),
    );
    assert_eq!(store.todo_sync.items[0].version, 1);
    assert!(SessionManager::note_update_locked(
      &mut store, "n1", "导入", "改后", &[], false, None, "human", None,
    )
    .unwrap());
    assert_eq!(store.todo_sync.outbox.last().unwrap().base_version, Some(1));

    // 已有条目版本更高快照覆盖：本地 version = base+1（update 一次），
    // 不照抄快照 version。
    let mut store = AccountsStoreFile::default();
    store.todo_sync.books.push(TodoBook {
      id: "global-note".to_string(),
      kind: "note".to_string(),
      title: "全局笔记".to_string(),
      owner_agent: None,
      account_key: None,
      is_global: true,
      rev: 5,
    });
    store.todo_sync.items.push(TodoItem {
      id: "n2".to_string(),
      book_id: "global-note".to_string(),
      text: "# 旧\n\n旧文".to_string(),
      version: 2,
      ..Default::default()
    });
    SessionManager::merge_todo_export_locked(
      &mut store,
      note_snapshot(vec![TodoItem {
        id: "n2".to_string(),
        book_id: "global-note".to_string(),
        text: "# 新\n\n新文".to_string(),
        version: 9,
        ..Default::default()
      }]),
    );
    assert_eq!(store.todo_sync.items[0].version, 3);
    let op = store.todo_sync.outbox.last().unwrap();
    assert_eq!(op.op_type, "update_item");
    assert_eq!(op.base_version, Some(2));
  }

  #[test]
  fn maam_import_deleted_state_enqueues_ops() {
    let mut store = AccountsStoreFile::default();
    store.todo_sync.books.push(TodoBook {
      id: "global-note".to_string(),
      kind: "note".to_string(),
      title: "全局笔记".to_string(),
      owner_agent: None,
      account_key: None,
      is_global: true,
      rev: 5,
    });
    // 本地活条目，快照已删且文本更新：update→delete 都入队。
    store.todo_sync.items.push(TodoItem {
      id: "n-del".to_string(),
      book_id: "global-note".to_string(),
      text: "# 甲\n\n旧".to_string(),
      version: 2,
      ..Default::default()
    });
    // 本地回收站，快照复活且文本更新：restore→update 入队。
    store.todo_sync.items.push(TodoItem {
      id: "n-revive".to_string(),
      book_id: "global-note".to_string(),
      text: "# 乙\n\n旧".to_string(),
      version: 3,
      deleted_at: Some("2026-12-21 22:00:00".to_string()),
      ..Default::default()
    });
    SessionManager::merge_todo_export_locked(
      &mut store,
      note_snapshot(vec![
        TodoItem {
          id: "n-del".to_string(),
          book_id: "global-note".to_string(),
          text: "# 甲\n\n新".to_string(),
          version: 5,
          deleted_at: Some("2026-12-21 23:00:00".to_string()),
          ..Default::default()
        },
        TodoItem {
          id: "n-revive".to_string(),
          book_id: "global-note".to_string(),
          text: "# 乙\n\n新".to_string(),
          version: 6,
          ..Default::default()
        },
      ]),
    );
    let ops: Vec<(&str, &str, Option<i64>)> = store
      .todo_sync
      .outbox
      .iter()
      .map(|op| {
        (
          op.op_type.as_str(),
          op.item_id.as_deref().unwrap_or_default(),
          op.base_version,
        )
      })
      .collect();
    assert_eq!(
      ops,
      vec![
        ("update_item", "n-del", Some(2)),
        ("delete_item", "n-del", Some(3)),
        ("restore_item", "n-revive", Some(3)),
        ("update_item", "n-revive", Some(3)),
      ]
    );
    let del = store.todo_sync.items.iter().find(|i| i.id == "n-del").unwrap();
    assert!(del.deleted_at.is_some());
    assert_eq!(del.version, 3);
    let revive = store
      .todo_sync
      .items
      .iter()
      .find(|i| i.id == "n-revive")
      .unwrap();
    assert!(revive.deleted_at.is_none());
    assert_eq!(revive.version, 4);
  }

  #[test]
  fn note_create_same_id_in_trash_revives_with_new_content() {
    let mut store = AccountsStoreFile::default();
    let book_id = SessionManager::ensure_note_book_locked(&mut store, None);
    let id = SessionManager::note_create_locked(
      &mut store,
      &book_id,
      "标题",
      "旧正文",
      &[],
      false,
      None,
      "human",
      None,
      Some("n-trash".to_string()),
    )
    .unwrap();
    assert!(SessionManager::todo_delete_locked(&mut store, &id, "human", None));
    // delete 不递增 version（与服务器一致）。
    assert_eq!(store.todo_sync.items[0].version, 1);
    store.todo_sync.outbox.clear();
    // 同 id 再保存：复活 + 新内容，不假成功。
    let id2 = SessionManager::note_create_locked(
      &mut store,
      &book_id,
      "标题",
      "新正文",
      &[],
      false,
      None,
      "human",
      None,
      Some("n-trash".to_string()),
    )
    .unwrap();
    assert_eq!(id2, "n-trash");
    let derived = SessionManager::derived_notes_locked(&store);
    assert_eq!(derived.len(), 1);
    assert_eq!(derived[0].content, "新正文");
    let ops: Vec<&str> = store
      .todo_sync
      .outbox
      .iter()
      .map(|op| op.op_type.as_str())
      .collect();
    assert_eq!(ops, vec!["restore_item", "update_item"]);
    assert_eq!(store.todo_sync.outbox[1].base_version, Some(1));
    assert_eq!(store.todo_sync.items[0].version, 2);
  }
}
