// 精简版 MD 笔记本编解码与派生视图（服务器化待办/笔记共用）。
// 旧转发层提示词协议已删除；本模块只保留
// 资源中心同步引擎与笔记 CRUD 仍在用的纯工具：标题/标签/置顶的
// text 编码约定、同步缓存条目 -> NoteRecord 派生、服务器时间解析、
// 按 id/标题定位笔记（浏览器伴侣 save_note 追加目标解析）。
use serde_json::Value;

use crate::storage::{NoteRecord, TodoBook, TodoItem, TodoSyncState};

/// 二期服务器化笔记本：笔记条目存资源中心 note_items（kind=note 本子），
/// text 为 MD 正文，模型无 title/tags/pinned 字段，约定编码如下
/// （与服务器页面对齐，见交付说明「MD 笔记本二期」）：
///   # <标题>
///   <!-- diehao-note {"tags":[...],"pinned":true,"source":"..."} -->
///
///   <MD 正文>
/// meta 行是 HTML 注释，MD 渲染不可见；无 meta 时 tags/pinned 为空。
/// 服务器/agent 直写的纯 MD（无此约定）按首个非空行取标题、正文即全文。
/// 全局本 id=global-note，账号本 id=note:<provider:uuid>（与待办本同构）。
pub const NOTE_GLOBAL_BOOK_ID: &str = "global-note";
/// 服务器 clean_note_text 上限（字符数），含标题/meta 行。
pub const NOTE_TEXT_MAX_CHARS: usize = 10_000;

pub fn note_book_id_for_account(account_key: &str) -> String {
  format!("note:{account_key}")
}

pub fn encode_note_text(
  title: &str,
  content: &str,
  tags: &[String],
  pinned: bool,
  source_label: Option<&str>,
) -> String {
  let mut meta = serde_json::Map::new();
  if !tags.is_empty() {
    meta.insert("tags".to_string(), Value::Array(tags.iter().map(|t| Value::String(t.clone())).collect()));
  }
  if pinned {
    meta.insert("pinned".to_string(), Value::Bool(true));
  }
  if let Some(src) = source_label.map(str::trim).filter(|s| !s.is_empty()) {
    meta.insert("source".to_string(), Value::String(src.to_string()));
  }
  let clean_title: String = title.trim().replace(['\n', '\r'], " ").chars().take(120).collect();
  let body = content.trim_end();
  if meta.is_empty() {
    if body.is_empty() {
      format!("# {clean_title}")
    } else {
      format!("# {clean_title}\n\n{body}")
    }
  } else {
    let meta_json = Value::Object(meta).to_string().replace("-->", "-- >");
    if body.is_empty() {
      format!("# {clean_title}\n<!-- diehao-note {meta_json} -->")
    } else {
      format!("# {clean_title}\n<!-- diehao-note {meta_json} -->\n\n{body}")
    }
  }
}

pub struct DecodedNote {
  pub title: String,
  pub content: String,
  pub tags: Vec<String>,
  pub pinned: bool,
  pub source_label: Option<String>,
}

fn title_from_first_line(text: &str) -> String {
  text
    .lines()
    .map(str::trim)
    .find(|l| !l.is_empty())
    .map(|l| l.trim_start_matches(['#', '-', '*', ' ']).chars().take(36).collect::<String>())
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| "未命名笔记".to_string())
}

pub fn decode_note_text(text: &str) -> DecodedNote {
  let mut lines = text.lines();
  let first = lines.next().unwrap_or_default();
  if let Some(raw_title) = first.trim().strip_prefix("# ") {
    let title: String = raw_title.trim().chars().take(120).collect();
    let rest: Vec<&str> = lines.collect();
    let mut idx = 0usize;
    let mut tags = Vec::new();
    let mut pinned = false;
    let mut source_label = None;
    // 紧随标题的 meta 注释行（容忍中间空行）
    let mut probe = 0usize;
    while probe < rest.len() && rest[probe].trim().is_empty() {
      probe += 1;
    }
    if probe < rest.len() {
      let line = rest[probe].trim();
      if let Some(json_part) = line
        .strip_prefix("<!-- diehao-note ")
        .and_then(|s| s.strip_suffix("-->"))
      {
        if let Ok(meta) = serde_json::from_str::<Value>(json_part.trim()) {
          if let Some(arr) = meta.get("tags").and_then(|v| v.as_array()) {
            tags = arr
              .iter()
              .filter_map(|t| t.as_str())
              .map(|t| t.trim().chars().take(24).collect::<String>())
              .filter(|t| !t.is_empty())
              .take(10)
              .collect();
          }
          pinned = meta.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false);
          source_label = meta
            .get("source")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().chars().take(80).collect::<String>())
            .filter(|s| !s.is_empty());
        }
        idx = probe + 1;
      }
    }
    let content = rest[idx..].join("\n").trim_start_matches(['\n', '\r']).trim_end().to_string();
    return DecodedNote {
      title: if title.is_empty() { title_from_first_line(text) } else { title },
      content,
      tags,
      pinned,
      source_label,
    };
  }
  DecodedNote {
    title: title_from_first_line(text),
    content: text.trim_end().to_string(),
    tags: Vec::new(),
    pinned: false,
    source_label: None,
  }
}

/// 服务器时间串 "YYYY-MM-DD HH:MM:SS"（Asia/Shanghai）→ epoch ms，解析失败 0。
pub fn parse_server_time_ms(raw: Option<&str>) -> u64 {
  let Some(raw) = raw.map(str::trim).filter(|s| s.len() >= 19) else {
    return 0;
  };
  let num = |a: usize, b: usize| raw.get(a..b).and_then(|s| s.parse::<i64>().ok());
  let (Some(y), Some(m), Some(d), Some(hh), Some(mm), Some(ss)) =
    (num(0, 4), num(5, 7), num(8, 10), num(11, 13), num(14, 16), num(17, 19))
  else {
    return 0;
  };
  // days-from-civil（Howard Hinnant 算法逆运算）
  let y_adj = if m <= 2 { y - 1 } else { y };
  let era = y_adj.div_euclid(400);
  let yoe = y_adj.rem_euclid(400);
  let mp = if m > 2 { m - 3 } else { m + 9 };
  let doy = (153 * mp + 2) / 5 + d - 1;
  let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  let days = era * 146_097 + doe - 719_468;
  let secs = days * 86_400 + hh * 3600 + mm * 60 + ss - 8 * 3600;
  if secs <= 0 { 0 } else { (secs as u64) * 1000 }
}

pub fn is_note_book(book: &TodoBook) -> bool {
  book.kind == "note"
}

/// 同步缓存里的笔记条目 → NoteRecord 视图（未删、kind=note 本子）。
/// legacy 为旧本地笔记（无存量，导入旧包/旧设备同步时才有），
/// 未迁移前按全局本展示，id 与条目重复时以条目为准。
pub fn derived_notes(todo: &TodoSyncState, legacy: &[NoteRecord]) -> Vec<NoteRecord> {
  let note_book_ids: Vec<&str> = todo
    .books
    .iter()
    .filter(|b| is_note_book(b))
    .map(|b| b.id.as_str())
    .collect();
  let mut out: Vec<NoteRecord> = todo
    .items
    .iter()
    .filter(|i| i.deleted_at.is_none() && note_book_ids.contains(&i.book_id.as_str()))
    .map(|i| note_record_from_item(todo, i))
    .collect();
  for note in legacy {
    if !out.iter().any(|n| n.id == note.id) {
      let mut n = note.clone();
      if n.book_id.is_none() {
        n.book_id = Some(NOTE_GLOBAL_BOOK_ID.to_string());
      }
      out.push(n);
    }
  }
  out.sort_by(|a, b| {
    b.pinned
      .cmp(&a.pinned)
      .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
      .then_with(|| a.id.cmp(&b.id))
  });
  out.truncate(2000);
  out
}

pub fn note_record_from_item(todo: &TodoSyncState, item: &TodoItem) -> NoteRecord {
  let decoded = decode_note_text(&item.text);
  let source_label = decoded.source_label.or_else(|| {
    if item.source_kind == "ai" {
      item.source_agent.as_ref().map(|agent| {
        let label = todo
          .agents
          .iter()
          .find(|a| &a.name == agent)
          .and_then(|a| a.display_name.clone())
          .or_else(|| {
            todo
              .bindings
              .iter()
              .find(|b| &b.agent_name == agent)
              .and_then(|b| b.display_name.clone())
          })
          .unwrap_or_else(|| agent.clone());
        format!("AI · {label}")
      })
    } else {
      None
    }
  });
  NoteRecord {
    id: item.id.clone(),
    title: decoded.title,
    content: decoded.content,
    tags: decoded.tags,
    pinned: decoded.pinned,
    source_label,
    created_at_ms: parse_server_time_ms(item.created.as_deref()),
    updated_at_ms: parse_server_time_ms(item.updated.as_deref()),
    book_id: Some(item.book_id.clone()),
    source_kind: Some(item.source_kind.clone()),
    source_agent: item.source_agent.clone(),
    conflict_of: item.conflict_of.clone(),
    rev: item.rev,
  }
}

/// 按 id（精确/唯一前缀）或标题定位笔记（浏览器伴侣 save_note 追加用）。
pub fn resolve_target_note<'a>(
  notes: &'a [NoteRecord],
  note_id: Option<&str>,
  title: Option<&str>,
) -> Option<&'a NoteRecord> {
  if let Some(raw_id) = note_id.map(str::trim).filter(|s| !s.is_empty()) {
    if let Some(exact) = notes.iter().find(|n| n.id.eq_ignore_ascii_case(raw_id)) {
      return Some(exact);
    }
    let mut ambiguous_prefix = false;
    if raw_id.len() >= 6 {
      let lower = raw_id.to_ascii_lowercase();
      let prefix_matches: Vec<&NoteRecord> = notes
        .iter()
        .filter(|n| n.id.to_ascii_lowercase().starts_with(&lower))
        .collect();
      if prefix_matches.len() == 1 {
        return Some(prefix_matches[0]);
      }
      if prefix_matches.len() > 1 {
        ambiguous_prefix = true;
      }
    }
    if !ambiguous_prefix {
      return None;
    }
  }

  if let Some(raw_title) = title.map(str::trim).filter(|s| !s.is_empty()) {
    let lower_title = raw_title.to_lowercase();
    let title_matches: Vec<&NoteRecord> = notes
      .iter()
      .filter(|n| n.title.trim().to_lowercase() == lower_title)
      .collect();
    if title_matches.len() == 1 {
      return Some(title_matches[0]);
    }
  }

  None
}

#[cfg(test)]
mod tests {
  use super::*;

  fn sample_note(id: &str, title: &str, content: &str, pinned: bool, updated: u64) -> NoteRecord {
    NoteRecord {
      id: id.to_string(),
      title: title.to_string(),
      content: content.to_string(),
      tags: vec!["架构".to_string()],
      pinned,
      source_label: None,
      created_at_ms: 100,
      updated_at_ms: updated,
      book_id: None,
      source_kind: None,
      source_agent: None,
      conflict_of: None,
      rev: 0,
    }
  }

  #[test]
  fn note_text_encode_decode_roundtrip_and_plain_md() {
    let text = encode_note_text(
      "会议纪要",
      "# 议程\n\n- 第一条",
      &["会议".to_string(), "方案".to_string()],
      true,
      Some("AI 单聊 · Muse"),
    );
    assert!(text.starts_with("# 会议纪要\n<!-- diehao-note "));
    let d = decode_note_text(&text);
    assert_eq!(d.title, "会议纪要");
    assert_eq!(d.content, "# 议程\n\n- 第一条");
    assert_eq!(d.tags, vec!["会议".to_string(), "方案".to_string()]);
    assert!(d.pinned);
    assert_eq!(d.source_label.as_deref(), Some("AI 单聊 · Muse"));

    // 无 meta 的纯 MD（服务器/agent 直写）：首行标题、全文正文
    let plain = decode_note_text("服务器直写的一段\n第二行");
    assert_eq!(plain.title, "服务器直写的一段");
    assert_eq!(plain.content, "服务器直写的一段\n第二行");
    assert!(plain.tags.is_empty() && !plain.pinned);

    // 只有标题无正文
    let only_title = decode_note_text(&encode_note_text("空正文", "", &[], false, None));
    assert_eq!(only_title.title, "空正文");
    assert_eq!(only_title.content, "");
  }

  #[test]
  fn resolve_note_by_exact_prefix_and_title() {
    let notes = vec![
      sample_note("abcdef12-3456-7890-aaaa-000000000001", "Rust 学习", "内容1", false, 10),
      sample_note("abcdef99-3456-7890-aaaa-000000000002", "API Design", "内容2", false, 20),
    ];
    assert_eq!(
      resolve_target_note(&notes, Some("ABCDEF12-3456-7890-AAAA-000000000001"), None).map(|n| n.id.as_str()),
      Some("abcdef12-3456-7890-aaaa-000000000001")
    );
    assert_eq!(
      resolve_target_note(&notes, Some("abcdef99"), None).map(|n| n.title.as_str()),
      Some("API Design")
    );
    // 歧义前缀不匹配，继续走标题匹配
    assert_eq!(
      resolve_target_note(&notes, Some("abcdef"), Some("rust 学习")).map(|n| n.title.as_str()),
      Some("Rust 学习")
    );
  }

  #[test]
  fn derived_notes_from_sync_cache() {
    let mut todo = TodoSyncState::default();
    todo.books.push(TodoBook {
      id: "note:muse:u1".to_string(),
      kind: "note".to_string(),
      title: "笔记".to_string(),
      owner_agent: None,
      account_key: Some("muse:u1".to_string()),
      is_global: false,
      rev: 1,
    });
    todo.books.push(TodoBook {
      id: NOTE_GLOBAL_BOOK_ID.to_string(),
      kind: "note".to_string(),
      title: "全局笔记".to_string(),
      owner_agent: None,
      account_key: None,
      is_global: true,
      rev: 1,
    });
    todo.items.push(TodoItem {
      id: "n-self".to_string(),
      book_id: "note:muse:u1".to_string(),
      text: encode_note_text("自有笔记", "正文A", &[], false, None),
      source_kind: "ai".to_string(),
      source_agent: Some("muse-1".to_string()),
      version: 1,
      updated: Some("2026-12-21 22:00:00".to_string()),
      ..Default::default()
    });
    todo.items.push(TodoItem {
      id: "n-global".to_string(),
      book_id: NOTE_GLOBAL_BOOK_ID.to_string(),
      text: "全局纯MD".to_string(),
      version: 1,
      ..Default::default()
    });
    todo.items.push(TodoItem {
      id: "n-trashed".to_string(),
      book_id: NOTE_GLOBAL_BOOK_ID.to_string(),
      text: "已删".to_string(),
      deleted_at: Some("2026-12-21 22:01:00".to_string()),
      ..Default::default()
    });
    let notes = derived_notes(&todo, &[]);
    assert_eq!(notes.len(), 2);
    let self_note = notes.iter().find(|n| n.id == "n-self").unwrap();
    assert_eq!(self_note.title, "自有笔记");
    assert_eq!(self_note.book_id.as_deref(), Some("note:muse:u1"));
    assert!(self_note.updated_at_ms > 0);
    assert_eq!(parse_server_time_ms(Some("1970-01-01 08:00:00")), 0);
    assert!(parse_server_time_ms(Some("2026-12-21 22:00:00")) > 1_700_000_000_000);
  }
}
