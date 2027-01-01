//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::protocol_client::{
  extract_markdown_media, ProtocolOutcome, ProtocolReply, SubmissionCheckpoint,
};
use crate::storage::{GroupMediaAttachment, QuotaDetail};

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}
#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct CueIdentity {
  pub user_id: String,
  pub email: Option<String>,
  pub name: Option<String>,
  pub avatar: Option<String>,
  pub quota_text: Option<String>,
  pub quota_percent: Option<u8>,
  pub quota_detail: Option<QuotaDetail>,
}
fn decode_cookie_value(raw: &str) -> String {
  let bytes = raw.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
        if let Ok(val) = u8::from_str_radix(hex, 16) {
          out.push(val);
          i += 3;
          continue;
        }
      }
    }
    out.push(bytes[i]);
    i += 1;
  }
  String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}
pub fn extract_cookie_value(cookie_header: &str, target_name: &str) -> Option<String> {
  for part in cookie_header.split(';') {
    let trimmed = part.trim();
    let Some((name, val)) = trimmed.split_once('=') else {
      continue;
    };
    if name.trim().eq_ignore_ascii_case(target_name) {
      let clean = val.trim().trim_matches('"');
      if !clean.is_empty() {
        return Some(decode_cookie_value(clean));
      }
    }
  }
  None
}
pub fn extract_cue_token(cookie_header: &str) -> Option<String> {
  extract_cookie_value(cookie_header, "cue_session_id")
    .or_else(|| extract_cookie_value(cookie_header, "session_id"))
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CueCallbackCredential {
  SessionToken(String),
  LoginCode(String),
}
pub fn extract_cue_callback_credential(
  callback_url: &str,
  expected_nonce: Option<&str>,
) -> Result<CueCallbackCredential, String> {
  let parsed = url::Url::parse(callback_url.trim())
    .map_err(|_| "Cue 回调地址格式无效".to_string())?;
  if !matches!(parsed.scheme(), "cue" | "cuedev") {
    return Err("Cue 回调协议不匹配".to_string());
  }
  if let Some(err) = parsed
    .query_pairs()
    .find(|(k, _)| k == "error")
    .map(|(_, v)| v.trim().to_string())
    .filter(|s| !s.is_empty())
  {
    return Err(format!("Cue 登录未完成: {err}"));
  }
  if let Some(expected) = expected_nonce.filter(|s| !s.is_empty()) {
    if let Some(actual) = parsed
      .query_pairs()
      .find(|(k, _)| k == "nonce")
      .map(|(_, v)| v.trim().to_string())
      .filter(|s| !s.is_empty())
    {
      if actual != expected {
        return Err("Cue 登录回调 nonce 校验失败".to_string());
      }
    }
  }
  for (k, v) in parsed.query_pairs() {
    let val = decode_cookie_value(v.trim());
    if val.is_empty() {
      continue;
    }
    match k.as_ref() {
      "token" | "cue_session_id" | "session_id" => {
        return Ok(CueCallbackCredential::SessionToken(val));
      }
      "login_code" => {
        return Ok(CueCallbackCredential::LoginCode(val));
      }
      _ => {}
    }
  }
  if let Some(frag) = parsed.fragment() {
    let frag_query = frag.split('#').next().unwrap_or(frag).trim_start_matches('?');
    for (k, v) in url::form_urlencoded::parse(frag_query.as_bytes()) {
      let val = decode_cookie_value(v.trim());
      if val.is_empty() {
        continue;
      }
      match k.as_ref() {
        "token" | "cue_session_id" | "session_id" => {
          return Ok(CueCallbackCredential::SessionToken(val));
        }
        "login_code" => {
          return Ok(CueCallbackCredential::LoginCode(val));
        }
        _ => {}
      }
    }
  }
  Err("Cue 登录回调缺少 token".to_string())
}
fn extract_credential_from_url(parsed: &url::Url) -> Option<CueCallbackCredential> {
  let mut login_code: Option<String> = None;
  for (k, v) in parsed.query_pairs() {
    let val = decode_cookie_value(v.trim());
    if val.is_empty() {
      continue;
    }
    match k.as_ref() {
      "token" | "cue_session_id" | "session_id" => {
        return Some(CueCallbackCredential::SessionToken(val));
      }
      "login_code" if login_code.is_none() => {
        login_code = Some(val);
      }
      _ => {}
    }
  }
  if let Some(frag) = parsed.fragment() {
    let frag_query = frag.split('#').next().unwrap_or(frag);
    let clean_query = frag_query.trim_start_matches('?');
    for (k, v) in url::form_urlencoded::parse(clean_query.as_bytes()) {
      let val = decode_cookie_value(v.trim());
      if val.is_empty() {
        continue;
      }
      match k.as_ref() {
        "token" | "cue_session_id" | "session_id" => {
          return Some(CueCallbackCredential::SessionToken(val));
        }
        "login_code" if login_code.is_none() => {
          login_code = Some(val);
        }
        _ => {}
      }
    }
  }
  login_code.map(CueCallbackCredential::LoginCode)
}
pub fn extract_cue_credential_from_input(raw: &str) -> Option<CueCallbackCredential> {
  let trimmed = raw.trim();
  if trimmed.is_empty() {
    return None;
  }
  if trimmed.starts_with("cue://") || trimmed.starts_with("cuedev://") {
    return extract_cue_callback_credential(trimmed, None).ok();
  }
  if trimmed.starts_with("intent://") {
    let normalized = format!("https://{}", trimmed.trim_start_matches("intent://"));
    if let Ok(parsed) = url::Url::parse(&normalized) {
      if let Some(cred) = extract_credential_from_url(&parsed) {
        return Some(cred);
      }
    }
  }
  if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
    if let Ok(parsed) = url::Url::parse(trimmed) {
      if let Some(cred) = extract_credential_from_url(&parsed) {
        return Some(cred);
      }
    }
    return None;
  }
  if let Some(tok) = extract_cue_token(trimmed) {
    return Some(CueCallbackCredential::SessionToken(tok));
  }
  if !trimmed.starts_with('[')
    && !trimmed.starts_with('{')
    && !trimmed.contains('\n')
    && !trimmed.contains('\t')
    && !trimmed.contains(' ')
    && !trimmed.contains(';')
    && !trimmed.contains('=')
    && trimmed.len() >= 16
  {
    return Some(CueCallbackCredential::SessionToken(trimmed.to_string()));
  }
  None
}
pub fn build_cue_cookie_specs(token: &str) -> Vec<crate::platform::ImportedCookieSpec> {
  let clean = token.trim().to_string();
  let max_age = Some(90 * 86_400);
  vec![
    crate::platform::ImportedCookieSpec {
      name: "cue_session_id".to_string(),
      value: clean.clone(),
      domain: ".cue.im".to_string(),
      path: "/".to_string(),
      secure: true,
      http_only: false,
      same_site: Some("lax".to_string()),
      max_age_secs: max_age,
    },
    crate::platform::ImportedCookieSpec {
      name: "session_id".to_string(),
      value: clean.clone(),
      domain: ".manus.im".to_string(),
      path: "/".to_string(),
      secure: true,
      http_only: false,
      same_site: Some("lax".to_string()),
      max_age_secs: max_age,
    },
    crate::platform::ImportedCookieSpec {
      name: "session_id".to_string(),
      value: clean,
      domain: "api.manus.im".to_string(),
      path: "/".to_string(),
      secure: true,
      http_only: false,
      same_site: Some("lax".to_string()),
      max_age_secs: max_age,
    },
  ]
}
pub fn extract_session_uid_from_url(raw: &str) -> Option<String> {
  let trimmed = raw.trim();
  if trimmed.is_empty() {
    return None;
  }
  if let Ok(parsed) = url::Url::parse(trimmed) {
    let segs: Vec<&str> = parsed
      .path_segments()
      .map(|s| s.filter(|p| !p.is_empty()).collect())
      .unwrap_or_default();
    if let Some(pos) = segs.iter().position(|s| *s == "chat" || *s == "session") {
      if let Some(uid) = segs.get(pos + 1) {
        if !uid.trim().is_empty() {
          return Some(uid.trim().to_string());
        }
      }
    }
    if let Some(q_uid) = parsed
      .query_pairs()
      .find(|(k, _)| k == "sessionId" || k == "sessionUid")
      .map(|(_, v)| v.trim().to_string())
      .filter(|v| !v.is_empty())
    {
      return Some(q_uid);
    }
  }
  if !trimmed.contains('/') && !trimmed.contains(':') && trimmed.len() >= 6 {
    return Some(trimmed.to_string());
  }
  None
}

#[cfg_attr(not(any(desktop, mobile)), allow(dead_code))]
pub async fn exchange_login_code_for_token(
  _proxy_url: Option<&url::Url>,
  _login_code: &str,
) -> Result<String, String> {
  Err(REMOVED_MSG.to_string())
}

#[cfg_attr(not(any(desktop, mobile)), allow(dead_code))]
pub async fn check_session(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<CueIdentity> {
  fallback()
}

pub async fn list_cue_agents(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<Vec<crate::storage::CueAgentProfile>> {
  fallback()
}
#[derive(Debug, Clone)]
pub struct CueRemoteMessage {
  pub id: String,
  pub role: String,
  pub content: String,
  pub created_at_ms: u64,
  pub attachments: Vec<(String, Option<String>, Option<String>)>,
}
#[derive(Debug, Clone)]
pub struct CueSendResult {
  pub reply: ProtocolReply,
  pub last_event_id: Option<String>,
  pub user_remote_id: Option<String>,
  pub assistant_remote_id: Option<String>,
}

/// 原实现会下载附件并转媒体；精简版只做本地 Markdown 媒体提取，不发请求。
pub async fn convert_attachments_to_media(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  text: &str,
  _attachments: Vec<(String, Option<String>, Option<String>)>,
) -> Vec<GroupMediaAttachment> {
  extract_markdown_media(text)
}

pub async fn send_and_stream_reply(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _timezone: Option<&str>,
  _prompt: &str,
  _bound_thread_url: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

pub async fn send_and_stream_reply_with_meta(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _timezone: Option<&str>,
  _prompt: &str,
  _bound_thread_url: Option<&str>,
  _last_remote_event_id: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _checkpoint: Option<SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<CueSendResult> {
  fallback()
}

pub async fn fetch_session_messages(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _bound_thread_url: Option<&str>,
) -> ProtocolOutcome<(String, String, Vec<CueRemoteMessage>, Option<String>)> {
  fallback()
}
#[allow(dead_code)]
pub enum CueListenerOutcome {
  Stopped,
  NeedsAuth(String),
  Disconnected(String),
}

/// 返回 `Stopped`：调用方据此结束监听循环，不触发登出、不重试。
pub async fn run_cue_session_listener(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _timezone: Option<&str>,
  _bound_thread_url: Option<&str>,
  _last_remote_event_id: Option<&str>,
  _cancel_rx: tokio::sync::watch::Receiver<bool>,
  _event_tx: tokio::sync::mpsc::UnboundedSender<(String, Option<String>, Vec<CueRemoteMessage>)>,
) -> CueListenerOutcome {
  CueListenerOutcome::Stopped
}
