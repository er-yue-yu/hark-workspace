use super::*;

impl SessionManager {
  #[allow(dead_code)]
  pub(super) fn collect_provider_cookie_urls(spec: &ProviderSpec) -> Vec<Url> {
    let mut urls = Vec::new();
    let mut seen = HashSet::new();
    if let Ok(u) = Url::parse(&spec.info.entry_url) {
      if seen.insert(u.as_str().to_string()) {
        urls.push(u);
      }
    }
    for origin in &spec.info.callback_origins {
      let trimmed = origin.trim().trim_end_matches('/');
      if trimmed.is_empty() {
        continue;
      }
      if let Ok(u) = Url::parse(&format!("{trimmed}/")) {
        if seen.insert(u.as_str().to_string()) {
          urls.push(u);
        }
      }
    }
    for host in spec.cookie_hosts() {
      let clean = host.trim().trim_start_matches('.').to_ascii_lowercase();
      if clean.is_empty() {
        continue;
      }
      if let Ok(u) = Url::parse(&format!("https://{clean}/")) {
        if seen.insert(u.as_str().to_string()) {
          urls.push(u);
        }
      }
    }
    urls
  }

  pub(super) async fn build_sync_bundle_payload(
    &self,
    app: &AppHandle,
    include_proxy: bool,
    account_keys: Option<&[String]>,
    include_history: bool,
    include_full_config: bool,
  ) -> Result<(crate::sync_bundle::SyncBundlePayload, usize), String> {
    let effective_include_proxy = include_proxy || include_full_config;
    let (
      accounts,
      group_chats,
      external_agents,
      cue_direct_chats,
      custom_providers,
      prompt_templates,
      notes,
      todo,
      proxy_pools,
      provider_order,
      app_config,
    ) = {
      let locked = self.inner.lock().await;
      if !locked.conflicts.is_empty() {
        return Err("存在 UUID 归属冲突，请先处理冲突后再导出".to_string());
      }
      let all_accounts = locked
        .store
        .accounts
        .iter()
        .filter(|a| {
          !locked
            .store
            .pending_cleanup
            .iter()
            .any(|p| p.provider_id == a.provider_id && p.uuid == a.uuid)
        })
        .cloned()
        .collect::<Vec<_>>();
      let total_count = all_accounts.len();
      let selected_set = account_keys.map(|keys| {
        keys
          .iter()
          .map(|k| k.trim().to_ascii_lowercase())
          .collect::<HashSet<String>>()
      });
      let accounts = all_accounts
        .into_iter()
        .filter(|a| {
          if let Some(ref set) = selected_set {
            let key = format!(
              "{}:{}",
              a.provider_id.as_str().to_ascii_lowercase(),
              a.uuid.to_ascii_lowercase()
            );
            set.contains(&key)
          } else {
            true
          }
        })
        .map(|mut cloned| {
          if !effective_include_proxy {
            cloned.proxy_url = None;
            cloned.proxy_via_relay = false;
            cloned.proxy_relay_url = None;
            cloned.proxy_skip_system_proxy = false;
            cloned.proxy_pool_id = None;
            cloned.proxy_pool_node_id = None;
            cloned.proxy_session_nonce = None;
          }
          cloned
        })
        .collect::<Vec<_>>();
      if selected_set.is_some() && total_count > 0 && accounts.is_empty() {
        return Err("请至少选择一个要同步的账号".to_string());
      }
      let proxy_pools = if !effective_include_proxy {
        Vec::new()
      } else if accounts.len() < total_count {
        let referenced_pool_ids = accounts
          .iter()
          .filter_map(|a| a.proxy_pool_id.as_deref())
          .map(str::trim)
          .filter(|id| !id.is_empty())
          .collect::<HashSet<&str>>();
        locked
          .store
          .proxy_pools
          .iter()
          .filter(|pool| referenced_pool_ids.contains(pool.id.as_str()))
          .cloned()
          .collect::<Vec<_>>()
      } else {
        locked.store.proxy_pools.clone()
      };
      let mut group_chats = if accounts.len() < total_count {
        let kept_keys = accounts
          .iter()
          .map(|a| (a.provider_id.clone(), a.uuid.to_ascii_lowercase()))
          .collect::<HashSet<(ProviderId, String)>>();
        locked
          .store
          .group_chats
          .iter()
          .cloned()
          .filter_map(|mut grp| {
            let member_kept = |m: &AccountKey| -> bool {
              let base = base_account_key(m);
              base.provider_id.is_external()
                || kept_keys.contains(&(base.provider_id, base.uuid.to_ascii_lowercase()))
            };
            grp.members.retain(&member_kept);
            grp.member_roles.retain(|r| member_kept(&r.member));
            grp.thread_bindings.retain(|tb| member_kept(&tb.member));
            if grp.commander.as_ref().is_some_and(|c| !grp.members.contains(c)) {
              grp.commander = grp.members.first().cloned();
            }
            if grp.members.iter().any(|m| !m.provider_id.is_external()) {
              Some(grp)
            } else {
              None
            }
          })
          .collect::<Vec<_>>()
      } else {
        locked.store.group_chats.clone()
      };
      let mut cue_direct_chats = if accounts.len() < total_count {
        let kept_keys = accounts
          .iter()
          .map(|a| (a.provider_id.clone(), a.uuid.to_ascii_lowercase()))
          .collect::<HashSet<(ProviderId, String)>>();
        locked
          .store
          .cue_direct_chats
          .iter()
          .cloned()
          .filter(|c| {
            let pid = c.provider_id.clone().unwrap_or_else(ProviderId::cue);
            pid.is_external() || kept_keys.contains(&(pid, c.account_uuid.to_ascii_lowercase()))
          })
          .collect::<Vec<_>>()
      } else {
        locked.store.cue_direct_chats.clone()
      };
      if include_history {
        locked.storage.include_history(&mut group_chats, &mut cue_direct_chats)?;
      }
      let app_config = if include_full_config {
        let s = &locked.store.settings;
        Some(crate::sync_bundle::SyncAppConfigBundle {
          computer_use: Some(s.computer_use.clone()),
          mcp_servers: s.mcp_servers.clone(),
          local_mcp: Some(s.local_mcp.clone()),
          local_gateway: Some(s.local_gateway.clone()),
          im_channels: s.im_channels.clone(),
          browser_bridge: Some(s.browser_bridge.clone()),
          relay_proxy: Some(s.relay_proxy.clone()),
          preferences: Some(crate::sync_bundle::SyncAppPreferences {
            minimize_to_tray: Some(s.minimize_to_tray),
            prevent_sleep: Some(s.prevent_sleep),
            global_shortcut: Some(s.global_shortcut.clone()),
            ui_zoom_percent: Some(s.ui_zoom_percent),
            auto_approve: Some(s.auto_approve),
            isolate_same_proxy_keep_alive: Some(s.isolate_same_proxy_keep_alive),
            max_warm_desktop_views: Some(s.max_warm_desktop_views),
            idle_reclaim_mins: Some(s.idle_reclaim_mins),
            silent_sync_interval_mins: Some(s.silent_sync_interval_mins),
            enable_protocol_transport: Some(s.enable_protocol_transport),
            reply_notification_enabled: Some(s.reply_notification_enabled),
            reply_sound_enabled: Some(s.reply_sound_enabled),
            reply_sound_preset: Some(s.reply_sound_preset.clone()),
            reply_sound_volume: Some(s.reply_sound_volume),
            notify_only_when_background: Some(s.notify_only_when_background),
            translation_engine: Some(s.translation_engine.clone()),
            translation_target_lang: Some(s.translation_target_lang.clone()),
            translation_secondary_lang: Some(s.translation_secondary_lang.clone()),
            translation_muse_uuids: s.translation_muse_uuids.clone(),
          }),
        })
      } else {
        None
      };
      (
        accounts,
        group_chats,
        locked.store.external_agents.clone(),
        cue_direct_chats,
        locked.store.custom_providers.clone(),
        locked.store.prompt_templates.clone(),
        // .maam 笔记快照：旧格式 notes（派生视图）+ todo 快照含 kind=note 本子/条目。
        Self::derived_notes_locked(&locked.store),
        Some(crate::storage::TodoExportSnapshot {
          books: locked.store.todo_sync.books.clone(),
          items: locked.store.todo_sync.items.clone(),
          bindings: locked.store.todo_sync.bindings.clone(),
        }),
        proxy_pools,
        locked.store.settings.provider_order.clone(),
        app_config,
      )
    };

    let mut account_cookies: std::collections::BTreeMap<String, Vec<platform::ImportedCookieSpec>> =
      std::collections::BTreeMap::new();
    let mut dot_oauth_credentials: std::collections::BTreeMap<
      String,
      crate::protocol_dot::DotOAuthCredentials,
    > = std::collections::BTreeMap::new();
    let mut cookie_account_count = 0usize;
    let profiles_root = {
      let locked = self.inner.lock().await;
      locked.app_data_dir.join("profiles")
    };

    for acc in &accounts {
      let Some(spec) = resolve_provider(&acc.provider_id) else {
        continue;
      };
      if !spec.info.enabled {
        continue;
      }
      let key_str = format!("{}:{}", acc.provider_id.as_str(), acc.uuid);
      let mut cookie_specs: Vec<platform::ImportedCookieSpec> = Vec::new();

      #[cfg(target_os = "macos")]
      {
        let _ = app;
        if let Ok(parsed_uuid) = Uuid::parse_str(&acc.uuid) {
          if let Ok(list) = platform::read_macos_cookie_specs_for_hosts(
            app,
            parsed_uuid,
            spec.cookie_hosts(),
          )
          .await
          {
            cookie_specs = list;
          }
        }
      }

      #[cfg(windows)]
      {
        let key = AccountKey {
          provider_id: acc.provider_id.clone(),
          uuid: acc.uuid.clone(),
        };
        if let Ok(list) = self
          .read_windows_cookie_specs_for_hosts(app, &key, spec.cookie_hosts())
          .await
        {
          cookie_specs = list;
        }
      }

      #[cfg(mobile)]
      {
        let urls = Self::collect_provider_cookie_urls(&spec)
          .into_iter()
          .map(|u| u.to_string())
          .collect::<Vec<_>>();
        if let Ok(list) = platform::mobile::export_profile_cookies(
          app,
          &acc.uuid,
          spec.cookie_hosts(),
          urls,
        )
        .await
        {
          cookie_specs = list
            .into_iter()
            .map(|c| platform::ImportedCookieSpec {
              name: c.name,
              value: c.value,
              domain: c.domain,
              path: c.path,
              secure: c.secure,
              http_only: c.http_only,
              same_site: c.same_site,
              max_age_secs: c.max_age_secs,
            })
            .collect();
        }
      }

      #[cfg(not(any(target_os = "macos", windows, mobile)))]
      {
        let _ = (app, &spec);
      }

      let mut has_account_auth = false;
      if !cookie_specs.is_empty() {
        account_cookies.insert(key_str.clone(), cookie_specs);
        has_account_auth = true;
      }
      if acc.provider_id.is_dot() {
        let dot_profile_dir = profiles_root.join(&acc.uuid);
        if let Some(creds) = crate::protocol_dot::load_oauth_credentials(&dot_profile_dir) {
          dot_oauth_credentials.insert(key_str, creds);
          has_account_auth = true;
        }
      }
      if has_account_auth {
        cookie_account_count += 1;
      }
    }

    let payload = crate::sync_bundle::SyncBundlePayload {
      schema_version: 1,
      exported_at_ms: now_ms(),
      source_platform: platform::current_platform_name().to_string(),
      accounts,
      account_cookies,
      dot_oauth_credentials,
      group_chats,
      external_agents,
      cue_direct_chats,
      custom_providers,
      prompt_templates,
      notes,
      todo,
      proxy_pools,
      provider_order,
      app_config,
    };
    Ok((payload, cookie_account_count))
  }

  fn merge_chat_messages(local: &mut Vec<GroupChatMessage>, incoming: Vec<GroupChatMessage>) {
    let mut positions: HashMap<_, _> = local.iter().enumerate()
      .map(|(index, message)| (message.id.clone(), index)).collect();
    let previous = local.len();
    for message in incoming {
      if let Some(&index) = positions.get(&message.id) {
        Self::merge_message_media_sync_blobs(&mut local[index], &message);
      } else {
        positions.insert(message.id.clone(), local.len());
        local.push(message);
      }
    }
    if local.len() != previous {
      local.sort_by_key(|message| message.created_at_ms);
    }
  }

  fn merge_chat_topic(chat: &mut CueDirectChatRecord, topic: DirectChatTopic) {
    if chat.active_topic_id.as_ref() == Some(&topic.id) {
      Self::merge_chat_messages(&mut chat.messages, topic.messages);
    } else if let Some(local) = chat.archived_topics.iter_mut().find(|item| item.id == topic.id) {
      Self::merge_chat_messages(&mut local.messages, topic.messages);
    } else {
      chat.archived_topics.push(topic);
    }
  }

  pub(super) async fn apply_sync_bundle(
    self: &Arc<Self>,
    app: &AppHandle,
    payload: crate::sync_bundle::SyncBundlePayload,
    include_proxy: bool,
    include_full_config: bool,
  ) -> Result<ImportSyncBundleResponse, String> {
    let include_proxy = include_proxy || include_full_config;
    let mut added_accounts = 0usize;
    let mut updated_accounts = 0usize;
    let mut merged_groups = 0usize;
    let mut merged_external_agents = 0usize;
    let mut merged_proxy_pools = 0usize;
    let mut merged_mcp_servers = 0usize;
    let mut restored_app_config = false;
    let mut proxy_changed_keys: Vec<AccountKey> = Vec::new();
    let mut pending_cookie_writes: Vec<(
      AccountKey,
      ProviderSpec,
      String,
      PathBuf,
      Vec<platform::ImportedCookieSpec>,
    )> = Vec::new();
    let mut pending_dot_writes: Vec<(
      AccountKey,
      PathBuf,
      crate::protocol_dot::DotOAuthCredentials,
    )> = Vec::new();
    let mut accepted_cookie_ts: HashMap<(ProviderId, String), u64> = HashMap::new();

    {
      let mut locked = self.inner.lock().await;
      if !locked.conflicts.is_empty() {
        return Err("存在 UUID 归属冲突，请先处理冲突后再导入".to_string());
      }
      let previous = locked.store.clone();

      if !payload.custom_providers.is_empty() {
        for cp in payload.custom_providers {
          let Some(pid) = ProviderId::parse(&cp.id).filter(|p| p.is_custom()) else {
            continue;
          };
          let Ok(parsed) = Url::parse(cp.entry_url.trim()) else {
            continue;
          };
          if parsed.scheme() != "https" || cp.name.trim().is_empty() {
            continue;
          }
          if !locked
            .store
            .custom_providers
            .iter()
            .any(|existing| existing.id == pid.as_str())
            && locked.store.custom_providers.len() < 30
          {
            locked.store.custom_providers.push(cp);
          }
        }
        crate::providers::sync_custom_providers(&locked.store.custom_providers);
      }

      for tpl in payload.prompt_templates {
        if tpl.id.trim().is_empty()
          || tpl.shortcut.trim().is_empty()
          || tpl.title.trim().is_empty()
          || tpl.content.trim().is_empty()
        {
          continue;
        }
        let exists = locked.store.prompt_templates.iter().any(|existing| {
          existing.id == tpl.id || existing.shortcut.eq_ignore_ascii_case(&tpl.shortcut)
        });
        if !exists {
          locked.store.prompt_templates.push(tpl);
        }
      }

      // 笔记快照合并：先并 todo 快照（含 kind=note 条目，笔记入 outbox
      // 推服务器），再并旧格式 notes（同 id 已有条目跳过，新条目进全局本）。
      if let Some(todo_snapshot) = payload.todo {
        Self::merge_todo_export_locked(&mut locked.store, todo_snapshot);
      }
      Self::import_legacy_notes_locked(&mut locked.store, payload.notes);
      self.mark_todo_dirty();

      if include_proxy && platform::SUPPORTS_ACCOUNT_PROXY {
        for mut pool in payload.proxy_pools {
          let pool_id = pool.id.trim().to_string();
          let pool_name = pool.name.trim().to_string();
          if pool_id.is_empty() || pool_name.is_empty() {
            continue;
          }
          pool.id = pool_id;
          pool.name = pool_name;

          let mut seen_proxies = HashSet::new();
          let mut clean_proxies = Vec::new();
          for raw_proxy in pool.proxies {
            if let Some(formatted) = platform::parse_account_proxy(&raw_proxy)
              .ok()
              .flatten()
              .map(|u| platform::format_account_proxy(&u))
            {
              if seen_proxies.insert(formatted.clone()) {
                clean_proxies.push(formatted);
              }
            }
          }
          pool.proxies = clean_proxies;
          pool.timezone = pool
            .timezone
            .as_deref()
            .and_then(|t| platform::parse_account_timezone(t).ok().flatten());
          pool.subscription_url = pool
            .subscription_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && crate::protocol_client::is_safe_public_url(s, false))
            .map(ToString::to_string);
          pool.node_filter = pool
            .node_filter
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
          pool
            .subscription_nodes
            .retain(|n| !n.id.trim().is_empty());

          let has_active_sub = pool.subscription_nodes.iter().any(|n| n.enabled);
          if pool.proxies.is_empty() && !has_active_sub && pool.subscription_url.is_none() {
            continue;
          }

          if let Some(existing) = locked.store.proxy_pools.iter_mut().find(|p| p.id == pool.id) {
            if pool.updated_at_ms > existing.updated_at_ms {
              *existing = pool;
              merged_proxy_pools += 1;
            } else if pool.updated_at_ms == 0 && existing.updated_at_ms == 0 {
              let mut changed = false;
              if existing.subscription_url.is_none() && pool.subscription_url.is_some() {
                existing.subscription_url = pool.subscription_url;
                if existing.node_filter.is_none() {
                  existing.node_filter = pool.node_filter;
                }
                changed = true;
              }
              for proxy in pool.proxies {
                if !existing.proxies.iter().any(|p| p == &proxy) {
                  existing.proxies.push(proxy);
                  changed = true;
                }
              }
              for node in pool.subscription_nodes {
                if !existing.subscription_nodes.iter().any(|n| n.id == node.id) {
                  existing.subscription_nodes.push(node);
                  changed = true;
                }
              }
              if changed {
                merged_proxy_pools += 1;
              }
            }
          } else {
            locked.store.proxy_pools.push(pool);
            merged_proxy_pools += 1;
          }
        }
      }

      let validate_pool_binding = |pools: &[ProxyPool],
                                   raw_pool_id: Option<&str>,
                                   raw_node_id: Option<&str>|
       -> (Option<String>, Option<String>) {
        let Some(pid) = raw_pool_id.map(str::trim).filter(|s| !s.is_empty()) else {
          return (None, None);
        };
        let Some(pool) = pools.iter().find(|p| p.id == pid) else {
          return (None, None);
        };
        let node_id = raw_node_id
          .map(str::trim)
          .filter(|s| !s.is_empty())
          .filter(|nid| {
            if let Some(raw_manual) = nid.strip_prefix("manual:") {
              pool.proxies.iter().any(|p| p == raw_manual)
            } else {
              pool
                .subscription_nodes
                .iter()
                .any(|n| n.enabled && n.id == *nid)
            }
          })
          .map(ToString::to_string);
        (Some(pid.to_string()), node_id)
      };

      let mut incoming_account_order: HashMap<(ProviderId, String), usize> = HashMap::new();
      let mut incoming_provider_counts: HashMap<ProviderId, usize> = HashMap::new();
      for (idx, incoming) in payload.accounts.iter().enumerate() {
        if let Some(norm_uuid) = normalize_uuid(&incoming.uuid) {
          let key = (incoming.provider_id.clone(), norm_uuid);
          if let std::collections::hash_map::Entry::Vacant(e) = incoming_account_order.entry(key) {
            e.insert(idx);
            *incoming_provider_counts
              .entry(incoming.provider_id.clone())
              .or_insert(0) += 1;
          }
        }
      }

      for mut incoming in payload.accounts {
        let Some(norm_uuid) = normalize_uuid(&incoming.uuid) else {
          continue;
        };
        if resolve_provider(&incoming.provider_id).is_none() {
          continue;
        }
        incoming.uuid = norm_uuid.clone();
        // 导入的自定义头像同样校验，非法/过大直接丢弃不阻断导入。
        incoming.custom_avatar_url = incoming
          .custom_avatar_url
          .as_deref()
          .and_then(|v| crate::storage::validate_custom_avatar_url(v).ok());
        incoming.login_email =
          crate::storage::clean_account_memo(incoming.login_email.as_deref(), 254);
        incoming.account_note =
          crate::storage::clean_account_memo(incoming.account_note.as_deref(), 500);
        if locked.store.accounts.iter().any(|existing| {
          existing.uuid == norm_uuid && existing.provider_id != incoming.provider_id
        }) {
          continue;
        }
        let proxy_valid = if include_proxy && platform::SUPPORTS_ACCOUNT_PROXY {
          incoming
            .proxy_url
            .as_deref()
            .and_then(|p| platform::parse_account_proxy(p).ok().flatten())
            .map(|u| platform::format_account_proxy(&u))
        } else {
          None
        };
        let (pool_id_valid, pool_node_id_valid) =
          if include_proxy && platform::SUPPORTS_ACCOUNT_PROXY {
            validate_pool_binding(
              &locked.store.proxy_pools,
              incoming.proxy_pool_id.as_deref(),
              incoming.proxy_pool_node_id.as_deref(),
            )
          } else {
            (None, None)
          };
        let tz_valid = incoming
          .timezone
          .as_deref()
          .and_then(|t| platform::parse_account_timezone(t).ok().flatten());

        if let Some(existing) = locked.store.accounts.iter_mut().find(|a| {
          a.provider_id == incoming.provider_id && a.uuid == incoming.uuid
        }) {
          let accept_cookie = existing.auth_state != AuthState::Authenticated
            || incoming.auth_updated_at_ms > existing.auth_updated_at_ms
            || (incoming.auth_updated_at_ms == 0 && existing.auth_updated_at_ms == 0);
          if accept_cookie {
            accepted_cookie_ts.insert(
              (incoming.provider_id.clone(), incoming.uuid.clone()),
              incoming.auth_updated_at_ms,
            );
          }
          if !incoming.alias.trim().is_empty() {
            existing.alias = incoming.alias.clone();
            existing.auto_alias = incoming.auto_alias;
          }
          if incoming.created_at_ms > 0
            && (existing.created_at_ms == 0 || incoming.created_at_ms < existing.created_at_ms)
          {
            existing.created_at_ms = incoming.created_at_ms;
          }
          if include_proxy && platform::SUPPORTS_ACCOUNT_PROXY {
            let prev_proxy_state = (
              existing.proxy_url.clone(),
              existing.proxy_via_relay,
              existing.proxy_relay_url.clone(),
              existing.proxy_skip_system_proxy,
              existing.proxy_pool_id.clone(),
              existing.proxy_pool_node_id.clone(),
            );
            if pool_id_valid.is_some() {
              existing.proxy_pool_id = pool_id_valid;
              existing.proxy_pool_node_id = pool_node_id_valid;
              existing.proxy_url = None;
              existing.proxy_via_relay = false;
              existing.proxy_relay_url = None;
              existing.proxy_skip_system_proxy = false;
            } else if proxy_valid.is_some() {
              existing.proxy_url = proxy_valid;
              existing.proxy_via_relay = incoming.proxy_via_relay;
              existing.proxy_relay_url = if existing.proxy_via_relay {
                incoming.proxy_relay_url.as_deref()
                  .and_then(|r| crate::singbox_sidecar::normalize_manual_relay_input(r).ok())
              } else { None };
              existing.proxy_skip_system_proxy =
                !existing.proxy_via_relay && incoming.proxy_skip_system_proxy;
              existing.proxy_pool_id = None;
              existing.proxy_pool_node_id = None;
            }
            if existing.proxy_session_nonce.is_none() && incoming.proxy_session_nonce.is_some() {
              existing.proxy_session_nonce = incoming.proxy_session_nonce;
            }
            let next_proxy_state = (
              existing.proxy_url.clone(),
              existing.proxy_via_relay,
              existing.proxy_relay_url.clone(),
              existing.proxy_skip_system_proxy,
              existing.proxy_pool_id.clone(),
              existing.proxy_pool_node_id.clone(),
            );
            if next_proxy_state != prev_proxy_state {
              proxy_changed_keys.push(AccountKey {
                provider_id: existing.provider_id.clone(),
                uuid: existing.uuid.clone(),
              });
            }
          }
          if tz_valid.is_some() {
            existing.timezone = tz_valid;
          }
          if existing.avatar_url.is_none() && incoming.avatar_url.is_some() {
            existing.avatar_url = incoming.avatar_url;
          }
          if incoming.custom_avatar_url.is_some() {
            existing.custom_avatar_url = incoming.custom_avatar_url;
          }
          if incoming.login_email.is_some() {
            existing.login_email = incoming.login_email;
          }
          if incoming.account_note.is_some() {
            existing.account_note = incoming.account_note;
          }
          if incoming.lightweight_chat
            && !existing.provider_id.is_dot()
            && !existing.provider_id.is_gemini()
            && !existing.provider_id.is_xiaodou()
          {
            existing.lightweight_chat = false; // 精简版：纯 WebView
          }
          if !incoming.cue_agents.is_empty() {
            for inc_agent in incoming.cue_agents {
              if !existing.cue_agents.iter().any(|a| a.agent_uid == inc_agent.agent_uid) {
                existing.cue_agents.push(inc_agent);
              }
            }
          }
          if existing.active_cue_agent_uid.is_none() && incoming.active_cue_agent_uid.is_some() {
            existing.active_cue_agent_uid = incoming.active_cue_agent_uid;
          }
          updated_accounts += 1;
        } else {
          let mut rec = incoming;
          accepted_cookie_ts.insert(
            (rec.provider_id.clone(), rec.uuid.clone()),
            rec.auth_updated_at_ms,
          );
          if include_proxy && platform::SUPPORTS_ACCOUNT_PROXY {
            if pool_id_valid.is_some() {
              rec.proxy_pool_id = pool_id_valid;
              rec.proxy_pool_node_id = pool_node_id_valid;
              rec.proxy_url = None;
              rec.proxy_via_relay = false;
              rec.proxy_relay_url = None;
              rec.proxy_skip_system_proxy = false;
            } else {
              rec.proxy_url = proxy_valid;
              rec.proxy_via_relay = rec.proxy_via_relay && rec.proxy_url.is_some();
              rec.proxy_relay_url = if rec.proxy_via_relay {
                rec.proxy_relay_url.as_deref()
                  .and_then(|r| crate::singbox_sidecar::normalize_manual_relay_input(r).ok())
              } else { None };
              rec.proxy_skip_system_proxy =
                !rec.proxy_via_relay && rec.proxy_url.is_some() && rec.proxy_skip_system_proxy;
              rec.proxy_pool_id = None;
              rec.proxy_pool_node_id = None;
            }
          } else {
            rec.proxy_url = None;
            rec.proxy_via_relay = false;
            rec.proxy_relay_url = None;
            rec.proxy_skip_system_proxy = false;
            rec.proxy_pool_id = None;
            rec.proxy_pool_node_id = None;
            rec.proxy_session_nonce = None;
          }
          rec.timezone = tz_valid;
          rec.auth_state = if rec.provider_id.is_custom() {
            AuthState::Authenticated
          } else {
            AuthState::Unknown
          };
          rec.cookie_expires_at_ms = None;
          rec.cookie_session_only = false;
          if rec.alias.trim().is_empty() {
            rec.alias = format!("账号 {}", locked.store.accounts.len() + 1);
            rec.auto_alias = true;
          }
          locked.store.accounts.push(rec);
          added_accounts += 1;
        }
      }

      for (pid, incoming_count) in incoming_provider_counts {
        if incoming_count < 2 {
          continue;
        }
        let slot_indices: Vec<usize> = locked
          .store
          .accounts
          .iter()
          .enumerate()
          .filter_map(|(idx, acc)| (acc.provider_id == pid).then_some(idx))
          .collect();
        if slot_indices.len() > 1 {
          let mut prov_accounts: Vec<_> = slot_indices
            .iter()
            .map(|&idx| locked.store.accounts[idx].clone())
            .collect();
          prov_accounts.sort_by_key(|acc| {
            incoming_account_order
              .get(&(acc.provider_id.clone(), acc.uuid.clone()))
              .copied()
              .unwrap_or(usize::MAX)
          });
          for (slot_idx, acc) in slot_indices.into_iter().zip(prov_accounts.into_iter()) {
            locked.store.accounts[slot_idx] = acc;
          }
        }
      }

      if !payload.provider_order.is_empty() {
        let valid_ids: HashSet<String> = all_provider_infos()
          .into_iter()
          .map(|p| p.id.as_str().to_string())
          .collect();
        let mut seen_order = HashSet::new();
        let mut next_order = Vec::new();
        for raw_id in payload.provider_order {
          let id = raw_id.trim().to_ascii_lowercase();
          if !id.is_empty() && valid_ids.contains(&id) && seen_order.insert(id.clone()) {
            next_order.push(id);
          }
        }
        for existing_id in &locked.store.settings.provider_order {
          let id = existing_id.trim().to_ascii_lowercase();
          if !id.is_empty() && valid_ids.contains(&id) && seen_order.insert(id.clone()) {
            next_order.push(id);
          }
        }
        if !next_order.is_empty() {
          locked.store.settings.provider_order = next_order;
        }
      }

      let local_dev_id = locked.store.settings.webdav.ensure_device_id();
      for ext in payload.external_agents {
        if ext.id.trim().is_empty() || ext.name.trim().is_empty() {
          continue;
        }
        let remote_hosted = ext
          .host_device_id
          .as_deref()
          .map(str::trim)
          .filter(|s| !s.is_empty())
          .is_some_and(|hid| hid != local_dev_id);

        if ext.kind == ExternalAgentKind::LocalCli && !remote_hosted && !include_full_config {
          // 默认不同步本机 CLI 命令；仅在开启「全量备份 / 恢复」总开关时恢复
          continue;
        }

        let validated = if remote_hosted {
          let Some(norm_id) = normalize_uuid(&ext.id) else {
            continue;
          };
          let clean_name: String = ext.name.trim().chars().take(40).collect();
          if clean_name.is_empty() {
            continue;
          }
          ExternalAgentRecord {
            id: norm_id,
            kind: ext.kind,
            name: clean_name,
            base_url: if ext.kind == ExternalAgentKind::LocalCli {
              String::new()
            } else {
              ext.base_url.trim().to_string()
            },
            api_key: String::new(),
            model: ext.model.trim().chars().take(120).collect(),
            command: String::new(),
            args: Vec::new(),
            workdir: None,
            created_at_ms: ext.created_at_ms,
            provider_preset: ext.provider_preset.trim().chars().take(40).collect(),
            supports_vision: ext.supports_vision,
            enable_computer_use: ext.enable_computer_use,
            host_device_id: ext.host_device_id.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
            host_device_name: ext
              .host_device_name
              .map(|s| s.trim().to_string())
              .filter(|s| !s.is_empty()),
          }
        } else {
          let Ok(mut norm) = group_transport::normalize_external_agent_input(
            Some(ext.id.as_str()),
            ext.kind,
            &ext.name,
            &ext.base_url,
            &ext.api_key,
            &ext.model,
            &ext.command,
            ext.args,
            ext.workdir.as_deref(),
            &ext.provider_preset,
            ext.supports_vision,
            ext.enable_computer_use,
            Some(ext.created_at_ms),
          ) else {
            continue;
          };
          if ext.kind == ExternalAgentKind::OpenaiApi
            && !crate::protocol_client::is_safe_public_url(&norm.base_url, true)
          {
            continue;
          }
          if norm.requires_host_binding() {
            norm.host_device_id = ext
              .host_device_id
              .map(|s| s.trim().to_string())
              .filter(|s| !s.is_empty());
            norm.host_device_name = ext
              .host_device_name
              .map(|s| s.trim().to_string())
              .filter(|s| !s.is_empty());
          }
          norm
        };

        if let Some(existing) = locked
          .store
          .external_agents
          .iter_mut()
          .find(|e| e.id == validated.id)
        {
          if existing
            .host_device_id
            .as_deref()
            .is_none_or(|hid| hid != local_dev_id)
            && (validated.host_device_id.is_some() || existing.host_device_id.is_some())
          {
            let mut changed_ext = false;
            if existing.host_device_id != validated.host_device_id {
              existing.host_device_id = validated.host_device_id;
              existing.host_device_name = validated.host_device_name;
              changed_ext = true;
            }
            if existing.name != validated.name {
              existing.name = validated.name;
              changed_ext = true;
            }
            if existing.model != validated.model && !validated.model.is_empty() {
              existing.model = validated.model;
              changed_ext = true;
            }
            if existing.enable_computer_use != validated.enable_computer_use {
              existing.enable_computer_use = validated.enable_computer_use;
              changed_ext = true;
            }
            if changed_ext {
              merged_external_agents += 1;
            }
          }
        } else {
          locked.store.external_agents.push(validated);
          merged_external_agents += 1;
        }
      }

      let mut incoming_group_order: HashMap<String, usize> = HashMap::new();
      for (idx, grp) in payload.group_chats.iter().enumerate() {
        let gid = grp.id.trim();
        if !gid.is_empty() {
          incoming_group_order.entry(gid.to_string()).or_insert(idx);
        }
      }

      for mut grp in payload.group_chats {
        if grp.id.trim().is_empty() || grp.name.trim().is_empty() {
          continue;
        }
        let accs_snapshot = locked.store.accounts.clone();
        let exts_snapshot = locked.store.external_agents.clone();
        let member_valid = |m: &AccountKey| -> bool {
          let base = base_account_key(m);
          if base.provider_id.is_external() {
            exts_snapshot.iter().any(|e| e.account_key() == base)
          } else {
            accs_snapshot
              .iter()
              .any(|a| a.provider_id == base.provider_id && a.uuid == base.uuid)
          }
        };
        // 导入的群聊自定义头像同样校验，非法/过大直接丢弃不阻断导入。
        grp.custom_avatar_url = grp
          .custom_avatar_url
          .as_deref()
          .and_then(|v| crate::storage::validate_custom_avatar_url(v).ok());
        grp.members.retain(&member_valid);
        grp.member_roles.retain(|r| member_valid(&r.member));
        grp.thread_bindings.retain(|tb| member_valid(&tb.member));
        if grp.commander.as_ref().is_some_and(|c| !grp.members.contains(c)) {
          grp.commander = grp.members.first().cloned();
        }
        if let Some(existing) = locked.store.group_chats.iter_mut().find(|g| g.id == grp.id) {
          for m in grp.members {
            if !existing.members.contains(&m) {
              existing.members.push(m);
            }
          }
          for role in grp.member_roles {
            if existing.members.contains(&role.member)
              && !existing.member_roles.iter().any(|r| r.member == role.member)
            {
              existing.member_roles.push(role);
            }
          }
          if existing.workflow_mode == GroupWorkflowMode::Parallel
            && grp.workflow_mode != GroupWorkflowMode::Parallel
          {
            existing.workflow_mode = grp.workflow_mode;
            existing.max_relay_hops = grp.max_relay_hops;
          }
          existing.cross_member_context = grp.cross_member_context;
          if grp.custom_avatar_url.is_some() {
            existing.custom_avatar_url = grp.custom_avatar_url;
          }
          if existing.commander.is_none() && grp.commander.is_some() {
            existing.commander = grp.commander.filter(|c| existing.members.contains(c));
          }
          if existing.shared_context.trim().is_empty() && !grp.shared_context.trim().is_empty() {
            existing.shared_context = grp.shared_context;
          }
          for sk in grp.shared_skills {
            if !existing.shared_skills.iter().any(|s| s.id == sk.id) {
              existing.shared_skills.push(sk);
            }
          }
          existing.allow_relay_return = grp.allow_relay_return;
          existing.max_revisits_per_member = grp.max_revisits_per_member;
          for card in grp.task_cards {
            if let Some(cur) = existing.task_cards.iter_mut().find(|c| c.id == card.id) {
              if card.updated_at_ms >= cur.updated_at_ms {
                *cur = card;
              }
            } else {
              existing.task_cards.push(card);
            }
          }
          for tpl in grp.relay_templates {
            if let Some(cur) = existing.relay_templates.iter_mut().find(|t| t.id == tpl.id) {
              if tpl.updated_at_ms >= cur.updated_at_ms {
                *cur = tpl;
              }
            } else {
              existing.relay_templates.push(tpl);
            }
          }
          let merged_report_date = match (
            existing.automation.last_daily_report_date.take(),
            grp.automation.last_daily_report_date.clone(),
          ) {
            (Some(a), Some(b)) => Some(if a >= b { a } else { b }),
            (Some(a), None) => Some(a),
            (None, b) => b,
          };
          existing.automation = grp.automation;
          existing.automation.last_daily_report_date = merged_report_date;
          Self::merge_chat_messages(&mut existing.messages, grp.messages);
        } else if !grp.members.is_empty() {
          locked.store.group_chats.push(grp);
          merged_groups += 1;
        }
      }

      if !incoming_group_order.is_empty() && locked.store.group_chats.len() > 1 {
        locked.store.group_chats.sort_by_key(|g| {
          incoming_group_order
            .get(g.id.as_str())
            .copied()
            .unwrap_or(usize::MAX)
        });
      }

      for mut dc in payload.cue_direct_chats {
        let Some(norm_uuid) = normalize_uuid(&dc.account_uuid) else {
          continue;
        };
        let target_pid = dc.provider_id.clone().unwrap_or_else(ProviderId::cue);
        let owner_exists = if target_pid.is_external() {
          locked.store.external_agents.iter().any(|e| {
            e.account_key()
              == AccountKey {
                provider_id: target_pid.clone(),
                uuid: norm_uuid.clone(),
              }
          })
        } else {
          locked
            .store
            .accounts
            .iter()
            .any(|a| a.provider_id == target_pid && a.uuid == norm_uuid)
        };
        if !owner_exists {
          continue;
        }
        dc.account_uuid = norm_uuid.clone();
        dc.provider_id = if target_pid.is_cue() {
          None
        } else {
          Some(target_pid.clone())
        };
        for m in &mut dc.messages {
          if matches!(
            m.status,
            GroupReplyStatus::Queued | GroupReplyStatus::Sending | GroupReplyStatus::Streaming
          ) {
            m.stage_label = None;
            if m.content.trim().is_empty() {
              m.status = GroupReplyStatus::Error;
              m.error.get_or_insert_with(|| "同步时上轮回复未完成".to_string());
            } else {
              m.status = GroupReplyStatus::Done;
            }
          }
        }
        if let Some(existing) = locked.store.cue_direct_chats.iter_mut().find(|c| {
          c.provider_id.as_ref().unwrap_or(&ProviderId::cue()) == &target_pid
            && c.account_uuid == norm_uuid
        }) {
          if existing.messages.is_empty() && existing.active_topic_id.is_none() {
            existing.active_topic_id = dc.active_topic_id.clone().filter(|id| {
              !existing.archived_topics.iter().any(|topic| &topic.id == id)
            });
            if existing.active_topic_id.is_some() {
              existing.active_topic_title = dc.active_topic_title.clone();
            }
          }
          let separate_topic = dc.active_topic_id.as_ref().is_some_and(|id| {
            existing.archived_topics.iter().any(|topic| &topic.id == id)
              || (existing.active_topic_id.is_some() && existing.active_topic_id.as_ref() != Some(id)
                && !existing.messages.iter().any(|local| dc.messages.iter().any(|msg| msg.id == local.id)))
          });
          if separate_topic {
            Self::archive_current_direct_topic(&mut dc);
          } else {
            if existing.thread_url.is_none() {
              existing.thread_url = dc.thread_url;
            }
            Self::merge_chat_messages(&mut existing.messages, dc.messages);
          }
          for topic in dc.archived_topics {
            Self::merge_chat_topic(existing, topic);
          }
          if existing.archived_topics.len() > 30 {
            existing.archived_topics.truncate(30);
          }
        } else {
          locked.store.cue_direct_chats.push(dc);
        }
      }

      if include_full_config {
        if let Some(app_cfg) = payload.app_config {
          if let Some(mut cu) = app_cfg.computer_use {
            cu.local_brain_agent_id = cu
              .local_brain_agent_id
              .map(|s| s.trim().to_string())
              .filter(|s| !s.is_empty());
            cu.local_brain_agent_keys =
              crate::storage::normalize_local_brain_agent_keys(&cu.local_brain_agent_keys);
            cu.max_steps = cu.max_steps.clamp(1, 30);
            locked.store.settings.computer_use = cu;
            restored_app_config = true;
          }
          for srv in app_cfg.mcp_servers {
            let clean_id = srv.id.trim().to_string();
            let clean_name = srv.name.trim().to_string();
            if clean_id.is_empty() || clean_name.is_empty() {
              continue;
            }
            if let Some(existing) = locked
              .store
              .settings
              .mcp_servers
              .iter_mut()
              .find(|m| m.id == clean_id || m.name.eq_ignore_ascii_case(&clean_name))
            {
              *existing = srv;
            } else if locked.store.settings.mcp_servers.len() < 60 {
              locked.store.settings.mcp_servers.push(srv);
            }
            merged_mcp_servers += 1;
            restored_app_config = true;
          }
          if let Some(mut lmcp) = app_cfg.local_mcp {
            if lmcp.port < 1024 {
              lmcp.port = crate::storage::default_local_mcp_port();
            }
            locked.store.settings.local_mcp = lmcp;
            restored_app_config = true;
          }
          if let Some(mut gw) = app_cfg.local_gateway {
            if gw.port < 1024 {
              gw.port = crate::storage::default_local_gateway_port();
            }
            locked.store.settings.local_gateway = gw;
            restored_app_config = true;
          }
          for ch in app_cfg.im_channels {
            if ch.id.trim().is_empty() {
              continue;
            }
            if let Some(existing) = locked
              .store
              .settings
              .im_channels
              .iter_mut()
              .find(|c| c.id == ch.id)
            {
              *existing = ch;
            } else if locked.store.settings.im_channels.len() < 30 {
              locked.store.settings.im_channels.push(ch);
            }
            restored_app_config = true;
          }
          if let Some(mut bb) = app_cfg.browser_bridge {
            if bb.port < 1024 {
              bb.port = 19731;
            }
            bb.max_agent_steps = bb.max_agent_steps.clamp(1, 30);
            locked.store.settings.browser_bridge = bb;
            restored_app_config = true;
          }
          if let Some(rp) = app_cfg.relay_proxy {
            locked.store.settings.relay_proxy = rp;
            restored_app_config = true;
          }
          if let Some(prefs) = app_cfg.preferences {
            let s = &mut locked.store.settings;
            if let Some(v) = prefs.minimize_to_tray {
              s.minimize_to_tray = v;
            }
            if let Some(v) = prefs.prevent_sleep {
              s.prevent_sleep = v;
            }
            if let Some(v) = prefs.global_shortcut {
              s.global_shortcut = v;
            }
            if let Some(v) = prefs.ui_zoom_percent {
              s.ui_zoom_percent = v.clamp(70, 150);
            }
            if let Some(v) = prefs.auto_approve {
              s.auto_approve = v;
            }
            if let Some(v) = prefs.isolate_same_proxy_keep_alive {
              s.isolate_same_proxy_keep_alive = v;
            }
            if let Some(v) = prefs.max_warm_desktop_views {
              s.max_warm_desktop_views = v.clamp(1, 12);
            }
            if let Some(v) = prefs.idle_reclaim_mins {
              s.idle_reclaim_mins = v.clamp(1, 240);
            }
            if let Some(v) = prefs.silent_sync_interval_mins {
              s.silent_sync_interval_mins = v.clamp(1, 1440);
            }
            // Slim fork: 导入备份时忽略协议直连开关，恒关闭。
            let _ = prefs.enable_protocol_transport;
            s.enable_protocol_transport = false;
            if let Some(v) = prefs.reply_notification_enabled {
              s.reply_notification_enabled = v;
            }
            if let Some(v) = prefs.reply_sound_enabled {
              s.reply_sound_enabled = v;
            }
            if let Some(v) = prefs.reply_sound_preset {
              s.reply_sound_preset = v;
            }
            if let Some(v) = prefs.reply_sound_volume {
              s.reply_sound_volume = v.clamp(0, 100);
            }
            if let Some(v) = prefs.notify_only_when_background {
              s.notify_only_when_background = v;
            }
            if let Some(v) = prefs.translation_engine.filter(|e| matches!(e.as_str(), "free" | "muse_side_chat" | "brain")) {
              s.translation_engine = v;
            }
            if let Some(v) = prefs.translation_target_lang.filter(|l| !l.trim().is_empty()) {
              s.translation_target_lang = v.trim().chars().take(24).collect();
            }
            if let Some(v) = prefs.translation_secondary_lang.filter(|l| !l.trim().is_empty()) {
              s.translation_secondary_lang = v.trim().chars().take(24).collect();
            }
            if !prefs.translation_muse_uuids.is_empty() {
              s.translation_muse_uuids = prefs
                .translation_muse_uuids
                .into_iter()
                .map(|x| x.trim().to_ascii_lowercase())
                .filter(|x| !x.is_empty())
                .collect();
            }
            restored_app_config = true;
          }
        }
      }

      let app_data_dir = locked.app_data_dir.clone();
      for acc in &locked.store.accounts {
        if !accepted_cookie_ts.contains_key(&(acc.provider_id.clone(), acc.uuid.clone())) {
          continue;
        }
        let key_str = format!("{}:{}", acc.provider_id.as_str(), acc.uuid);
        if acc.provider_id.is_dot() {
          if let Some(creds) = payload.dot_oauth_credentials.get(&key_str) {
            pending_dot_writes.push((
              AccountKey {
                provider_id: acc.provider_id.clone(),
                uuid: acc.uuid.clone(),
              },
              app_data_dir.join("profiles").join(&acc.uuid),
              creds.clone(),
            ));
          }
        }
        let Some(specs) = payload.account_cookies.get(&key_str) else {
          continue;
        };
        if specs.is_empty() {
          continue;
        }
        let Some(spec) = resolve_provider(&acc.provider_id) else {
          continue;
        };
        if !spec.info.enabled {
          continue;
        }
        let mut merged_specs = specs.clone();
        if acc.provider_id.is_cue() {
          let extracted_tok = specs
            .iter()
            .find(|c| {
              c.name.trim().eq_ignore_ascii_case("cue_session_id") && !c.value.trim().is_empty()
            })
            .or_else(|| {
              specs.iter().find(|c| {
                c.name.trim().eq_ignore_ascii_case("session_id") && !c.value.trim().is_empty()
              })
            })
            .map(|c| c.value.trim().to_string());
          if let Some(tok) = extracted_tok {
            for extra in crate::protocol_cue::build_cue_cookie_specs(&tok) {
              let already_has = merged_specs.iter().any(|existing| {
                existing.name == extra.name
                  && existing.domain.eq_ignore_ascii_case(&extra.domain)
                  && existing.path == extra.path
              });
              if !already_has {
                merged_specs.push(extra);
              }
            }
          }
        }
        let key = AccountKey {
          provider_id: acc.provider_id.clone(),
          uuid: acc.uuid.clone(),
        };
        let effective_proxy_raw = Self::resolve_account_effective_proxy(&locked.store, &acc)
          .ok()
          .flatten()
          .and_then(|u| crate::proxy_bridge::resolve_local_http_proxy(&u).ok().or(Some(u)))
          .map(|u| u.to_string())
          .unwrap_or_default();
        pending_cookie_writes.push((
          key,
          spec,
          effective_proxy_raw,
          app_data_dir.join("profiles").join(&acc.uuid),
          merged_specs,
        ));
      }

      for key in &proxy_changed_keys {
        if let Some(acc) = locked
          .store
          .accounts
          .iter()
          .find(|a| a.provider_id == key.provider_id && a.uuid == key.uuid)
        {
          let eff = Self::resolve_account_effective_proxy(&locked.store, acc)
            .ok()
            .flatten();
          crate::protocol_client::evict_protocol_http_client(eff.as_ref());
        }
        #[cfg(desktop)]
        {
          locked.prewarm_failed.remove(key);
          if let Some(entry) = locked.warm_pool.remove(key) {
            Self::close_warm_entry(app, entry);
          }
        }
      }

      if let Err(error) = locked.persist() {
        locked.store = previous;
        crate::providers::sync_custom_providers(&locked.store.custom_providers);
        return Err(error);
      }
    }

    let proxy_sync_error = if merged_proxy_pools > 0 || !proxy_changed_keys.is_empty() {
      self.sync_singbox_runtime(app).await.err()
    } else {
      None
    };

    let mut skipped_cookie_accounts = 0usize;
    let mut first_cookie_err: Option<String> = None;
    let mut refreshed_keys: Vec<AccountKey> = Vec::new();

    let mut cookie_ok_keys: HashSet<AccountKey> = HashSet::new();

    for (key, spec, proxy_raw, profile_dir, specs) in pending_cookie_writes {
      let Ok(url) = Url::parse(&spec.info.entry_url) else {
        skipped_cookie_accounts += 1;
        continue;
      };
      let clear_hosts = spec.cookie_hosts();
      match self
        .write_imported_cookies_to_store(app, &key, &url, &proxy_raw, &profile_dir, &specs, &clear_hosts)
        .await
      {
        Ok(_) => {
          cookie_ok_keys.insert(key.clone());
          if !refreshed_keys.contains(&key) {
            refreshed_keys.push(key);
          }
        }
        Err(err) => {
          eprintln!(
            "[sync-cookie-import] failed {:?} {}: {}",
            key.provider_id, key.uuid, err
          );
          if first_cookie_err.is_none() {
            first_cookie_err = Some(err);
          }
          skipped_cookie_accounts += 1;
        }
      }
    }

    for (key, profile_dir, creds) in pending_dot_writes {
      match crate::protocol_dot::save_oauth_credentials(&profile_dir, &creds) {
        Ok(_) => {
          cookie_ok_keys.insert(key.clone());
          if !refreshed_keys.contains(&key) {
            refreshed_keys.push(key);
          }
        }
        Err(err) => {
          eprintln!("[sync-dot-oauth-import] failed {}: {}", key.uuid, err);
          if first_cookie_err.is_none() {
            first_cookie_err = Some(err);
          }
          if !cookie_ok_keys.contains(&key) {
            skipped_cookie_accounts += 1;
          }
        }
      }
    }
    let imported_cookie_accounts = cookie_ok_keys.len();

    let snap = {
      let mut locked = self.inner.lock().await;
      let sync_mark_ts = now_ms();
      locked
        .recent_synced_cookie_keys
        .retain(|_, ts| sync_mark_ts.saturating_sub(*ts) <= 60_000);
      for key in &refreshed_keys {
        locked.account_page_errors.remove(key);
        locked
          .recent_synced_cookie_keys
          .insert(key.clone(), sync_mark_ts);
        #[cfg(desktop)]
        {
          locked.prewarm_failed.remove(key);
          locked.cookie_checked_at.remove(key);
        }
        if let Some(target) = locked
          .store
          .accounts
          .iter_mut()
          .find(|a| a.provider_id == key.provider_id && a.uuid == key.uuid)
        {
          target.auth_state = if target.provider_id.is_custom() {
            AuthState::Authenticated
          } else {
            AuthState::Unknown
          };
          if let Some(&ts) = accepted_cookie_ts.get(&(key.provider_id.clone(), key.uuid.clone())) {
            if ts > target.auth_updated_at_ms {
              target.auth_updated_at_ms = ts;
            }
          }
          target.cookie_expires_at_ms = None;
          target.cookie_session_only = false;
        }
      }
      if restored_app_config {
        self.auto_approve.store(locked.store.settings.auto_approve, Ordering::SeqCst);
        self.ui_zoom_percent.store(locked.store.settings.ui_zoom_percent, Ordering::SeqCst);
        #[cfg(desktop)]
        crate::platform::set_prevent_sleep(locked.store.settings.prevent_sleep);
      }
      locked.persist_metadata()?;
      let mut notice = format!(
        "同步完成：新增 {} 个账号，更新 {} 个账号，写入 {} 个账号登录态",
        added_accounts, updated_accounts, imported_cookie_accounts
      );
      if restored_app_config {
        notice.push_str("，已恢复全量配置（大脑 / MCP / 网关 / 偏好）");
      }
      if merged_proxy_pools > 0 {
        notice.push_str(&format!("，合并 {} 个代理池", merged_proxy_pools));
      }
      if let Some(error) = proxy_sync_error {
        notice.push_str(&format!("，代理池启动失败（{error}）"));
      }
      if skipped_cookie_accounts > 0 {
        let reason = first_cookie_err.unwrap_or_else(|| "未知错误".to_string());
        notice.push_str(&format!(
          "，{} 个账号登录态写入失败（{}）",
          skipped_cookie_accounts, reason
        ));
      }
      locked.notice = Some(notice);
      Self::snapshot_from_locked(&locked)
    };

    self.emit_snapshot(app, &snap);

    #[cfg(desktop)]
    if restored_app_config {
      let (bridge_cfg, local_mcp_cfg, im_cfgs, gateway_enabled) = {
        let locked = self.inner.lock().await;
        (
          locked.store.settings.browser_bridge.clone(),
          locked.store.settings.local_mcp.clone(),
          locked.store.settings.im_channels.clone(),
          locked.store.settings.local_gateway.enabled,
        )
      };
      self
        .browser_bridge
        .sync_with_config(Arc::clone(self), app.clone(), bridge_cfg)
        .await;
      self
        .local_mcp
        .sync_with_config(Arc::clone(self), local_mcp_cfg)
        .await;
      self
        .im_channels
        .sync_channels(Arc::clone(self), app.clone(), im_cfgs);
      crate::extensions::sync_restored_local_gateway(
        app.clone(),
        Arc::clone(self),
        gateway_enabled,
      )
      .await;
    }

    for key in &refreshed_keys {
      if key.provider_id.is_cue() {
        let _ = self.refresh_cue_account_status(app, &key.uuid).await;
      } else if key.provider_id.is_xiaodou()
        || key.provider_id.is_dot()
        || key.provider_id.is_gemini()
      {
        let _ = self
          .refresh_lightweight_account_status(app, key.clone(), false)
          .await;
      } else if key.provider_id.is_hark() || key.provider_id.is_muse() {
        let is_lightweight = {
          let locked = self.inner.lock().await;
          locked
            .store
            .accounts
            .iter()
            .any(|a| a.provider_id == key.provider_id && a.uuid == key.uuid && a.lightweight_chat)
        };
        if is_lightweight {
          let _ = self
            .refresh_lightweight_account_status(app, key.clone(), false)
            .await;
        }
      }
    }

    #[cfg(desktop)]
    for key in &refreshed_keys {
      let should_reload = {
        let locked = self.inner.lock().await;
        locked
          .active_slot
          .as_ref()
          .is_some_and(|s| &s.account_key == key)
          || locked.warm_pool.contains_key(key)
      };
      if should_reload {
        let _ = self
          .reload_account(app, key.provider_id.as_str(), &key.uuid)
          .await;
      }
    }

    let final_snap = self.get_snapshot().await;

    Ok(ImportSyncBundleResponse {
      snapshot: final_snap,
      summary: crate::sync_bundle::SyncImportSummary {
        added_accounts,
        updated_accounts,
        imported_cookie_accounts,
        skipped_cookie_accounts,
        merged_groups,
        merged_external_agents,
        merged_proxy_pools,
        merged_mcp_servers,
        restored_app_config,
      },
    })
  }

  pub async fn export_sync_bundle(
    &self,
    app: &AppHandle,
    passphrase: String,
    include_proxy: bool,
    account_keys: Option<Vec<String>>,
    include_full_config: bool,
  ) -> Result<crate::sync_bundle::ExportSyncBundleResponse, String> {
    let (payload, cookie_account_count) = self
      .build_sync_bundle_payload(
        app,
        include_proxy,
        account_keys.as_deref(),
        true,
        include_full_config,
      )
      .await?;
    let account_count = payload.accounts.len();
    let bundle_json = crate::sync_bundle::encrypt_sync_bundle(&payload, &passphrase)?;
    if bundle_json.len() > crate::sync_bundle::MAX_SYNC_BODY_BYTES {
      return Err("加密备份超过 16 MB 导入上限，请分批选择账号导出".to_string());
    }
    let filename = format!("account-manager-sync-{}.maam", now_ms() / 1000);

    #[cfg(desktop)]
    let (saved_path, download_id) = {
      let base_dir = self
        .configured_download_directory()
        .or_else(|| app.path().download_dir().ok().filter(|p| p.is_dir()))
        .unwrap_or_else(|| app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".")));
      if let Ok(dest) = Self::write_download_file(&base_dir, &filename, |output| {
        std::io::Write::write_all(output, bundle_json.as_bytes())
      }) {
        let id = self.download_counter.fetch_add(1, Ordering::SeqCst);
        self
          .recent_downloads
          .lock()
          .unwrap()
          .insert(id, dest.clone());
        (Some(dest.to_string_lossy().to_string()), Some(id))
      } else {
        (None, None)
      }
    };
    #[cfg(mobile)]
    let (saved_path, download_id) = (
      Some(
        Self::save_mobile_export(app, &filename, bundle_json.as_bytes(), "application/octet-stream")
          .await?,
      ),
      None,
    );

    Ok(crate::sync_bundle::ExportSyncBundleResponse {
      filename,
      saved_path,
      download_id,
      bundle_json,
      account_count,
      cookie_account_count,
    })
  }

  pub async fn import_sync_bundle(
    self: &Arc<Self>,
    app: &AppHandle,
    bundle_json: String,
    passphrase: String,
    include_proxy: bool,
    include_full_config: bool,
  ) -> Result<ImportSyncBundleResponse, String> {
    let payload = crate::sync_bundle::decrypt_sync_bundle(&bundle_json, &passphrase)?;
    self
      .apply_sync_bundle(app, payload, include_proxy, include_full_config)
      .await
  }

  pub async fn start_lan_sync_share(
    &self,
    app: &AppHandle,
    passphrase: Option<String>,
    include_proxy: bool,
    account_keys: Option<Vec<String>>,
    include_full_config: bool,
  ) -> Result<crate::sync_bundle::LanSyncShareInfo, String> {
    #[cfg(target_os = "android")]
    if !crate::platform::mobile::ensure_local_network_permission(app).await? {
      return Err("未授予本地网络权限，请在系统设置中允许叠号访问本地网络后重试".to_string());
    }
    let _ = self.stop_lan_sync_share(app).await;

    let pass = match passphrase.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
      Some(p) => crate::sync_bundle::validate_sync_passphrase(p)?,
      None => crate::sync_bundle::generate_lan_pin(),
    };

    let (payload, cookie_account_count) = self
      .build_sync_bundle_payload(
        app,
        include_proxy,
        account_keys.as_deref(),
        false,
        include_full_config,
      )
      .await?;
    let account_count = payload.accounts.len();
    let encrypted = crate::sync_bundle::encrypt_sync_bundle(&payload, &pass)?;
    let started = crate::sync_bundle::spawn_lan_sync_server(encrypted, pass.clone(), 3, 180).await?;

    {
      let mut locked = self.inner.lock().await;
      if let Some(prev) = locked.lan_sync_cancel.take() {
        let _ = prev.send(());
      }
      locked.lan_sync_cancel = Some(started.cancel_tx);
    }

    Ok(crate::sync_bundle::LanSyncShareInfo {
      mode: "lan".to_string(),
      relay_url: None,
      address: started.address,
      passphrase: pass,
      sync_uri: started.sync_uri,
      qr_svg: started.qr_svg,
      expires_at_ms: started.expires_at_ms,
      max_downloads: started.max_downloads,
      account_count,
      cookie_account_count,
    })
  }

  pub async fn stop_lan_sync_share(&self, _app: &AppHandle) -> Result<(), String> {
    let mut locked = self.inner.lock().await;
    if let Some(cancel) = locked.lan_sync_cancel.take() {
      let _ = cancel.send(());
    }
    Ok(())
  }

  pub async fn pull_lan_sync_share(
    self: &Arc<Self>,
    app: &AppHandle,
    address: String,
    passphrase: String,
    include_proxy: bool,
    include_full_config: bool,
  ) -> Result<ImportSyncBundleResponse, String> {
    if address.trim().starts_with("maam-sync://relay/") {
      // Slim fork: 官方/Cloudflare 中转已移除，只接受局域网地址与加密备份文件。
      return Err("中转同步已移除，请使用局域网地址或加密备份文件".to_string());
    }
    let (ip, port, pass) = crate::sync_bundle::parse_lan_target(&address, &passphrase)?;
    #[cfg(target_os = "android")]
    if !crate::platform::mobile::ensure_local_network_permission(app).await? {
      return Err("未授予本地网络权限，请在系统设置中允许叠号访问本地网络后重试".to_string());
    }
    let encrypted = crate::sync_bundle::fetch_lan_sync_bundle(ip, port, &pass).await?;
    let payload = crate::sync_bundle::decrypt_sync_bundle(&encrypted, &pass)?;
    self
      .apply_sync_bundle(app, payload, include_proxy, include_full_config)
      .await
  }

  pub async fn scan_sync_qr_code(&self, app: &AppHandle) -> Result<ScanQrResult, String> {
    #[cfg(mobile)]
    {
      let res = platform::mobile::scan_qr_code(app).await?;
      Ok(ScanQrResult {
        content: res.content,
        cancelled: res.cancelled,
      })
    }
    #[cfg(not(mobile))]
    {
      let _ = app;
      Err("桌面端请使用加密备份文件或输入局域网同步地址".to_string())
    }
  }

  pub(super) fn group_metadata_event_payload(
    g: &GroupChatRecord,
  ) -> crate::self_hosted_sync::SyncEventPayload {
    let mut slim = g.clone();
    slim.messages.clear();
    crate::self_hosted_sync::SyncEventPayload::GroupUpsert { group: slim }
  }

  pub(super) fn sanitize_sync_message_for_event(msg: &GroupChatMessage) -> GroupChatMessage {
    let mut out = msg.clone();
    for m in &mut out.media {
      if m.url.starts_with("data:") && m.url.len() > 128 * 1024 {
        m.url.clear();
      }
    }
    out
  }

  pub(super) fn merge_message_media_sync_blobs(
    existing: &mut GroupChatMessage,
    incoming: &GroupChatMessage,
  ) -> bool {
    if incoming.media.is_empty() {
      return false;
    }
    if existing.media.is_empty() {
      existing.media = incoming.media.clone();
      return true;
    }
    let mut changed = false;
    for inc in &incoming.media {
      let Some(ref sha) = inc.sync_blob_sha256 else {
        continue;
      };
      if let Some(target) = existing.media.iter_mut().find(|em| {
        em.sync_blob_sha256.is_none()
          && ((em.local_path.is_some() && em.local_path == inc.local_path)
            || (!em.url.is_empty() && em.url == inc.url)
            || (em.name.is_some() && em.name == inc.name && em.kind == inc.kind))
      }) {
        target.sync_blob_sha256 = Some(sha.clone());
        changed = true;
      }
    }
    changed
  }

  pub(crate) fn spawn_self_hosted_event_push(
    app: &AppHandle,
    cfg: &crate::storage::WebDavConfig,
    kind: &'static str,
    entity_id: String,
    payload: crate::self_hosted_sync::SyncEventPayload,
  ) {
    Self::spawn_self_hosted_event_push_with_media(app, cfg, None, kind, entity_id, payload);
  }

  pub(super) fn spawn_self_hosted_event_push_with_media(
    _app: &AppHandle,
    _cfg: &crate::storage::WebDavConfig,
    _app_data_dir: Option<PathBuf>,
    _kind: &'static str,
    _entity_id: String,
    _payload: crate::self_hosted_sync::SyncEventPayload,
  ) {
    // Slim fork: 自建实时同步已移除，事件推送恒为 no-op。
    return;
  }

  pub(super) fn resolve_remote_target_for_external(
    locked: &InnerState,
    ext: &ExternalAgentRecord,
  ) -> Option<String> {
    let local_id = locked.store.settings.webdav.sync_device_id.trim();
    let host_id = ext.host_device_id.as_deref()?.trim();
    if host_id.is_empty() || host_id == local_id {
      None
    } else {
      Some(host_id.to_string())
    }
  }

}
