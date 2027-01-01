//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::protocol_client::{ProtocolOutcome, ProtocolReply, SubmissionCheckpoint};
use crate::storage::{GroupMediaAttachment, QuotaDetail};
use base64::Engine as _;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use url::Url;
use uuid::Uuid;

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}
pub const DOT_OAUTH_CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
pub const DOT_OAUTH_ISSUER: &str = "https://auth.openai.com";
pub const DOT_OAUTH_PORTS: [u16; 2] = [1455, 1457];
pub const DOT_OAUTH_CALLBACK_PATH: &str = "/auth/callback";
pub const DOT_OAUTH_SCOPE: &str = "openid profile email offline_access";
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DotOAuthCredentials {
  pub access_token: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub refresh_token: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub id_token: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub account_id: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub plan_type: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub email: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub display_name: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub avatar_url: Option<String>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub expires_at_ms: Option<u64>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DotManualCallbackInput {
  AuthCode {
    code: String,
    state: Option<String>,
  },
  AccessToken(String),
}
#[derive(Debug, Clone)]
pub struct DotSessionInfo {
  pub access_token: String,
  pub account_id: Option<String>,
  pub plan_type: Option<String>,
  pub display_name: Option<String>,
  pub email: Option<String>,
  pub avatar_url: Option<String>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DotRoomMessage {
  pub id: String,
  pub text: String,
  pub created_at_ms: u64,
  pub media: Vec<GroupMediaAttachment>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DotFollowupMeta {
  pub room_id: String,
  pub sent_msg_id: Option<String>,
  pub sent_req_id: String,
  pub dot_member_user_ids: HashSet<String>,
  pub baseline_msg_ids: HashSet<String>,
  pub initial_remote_ids: Vec<String>,
}
#[derive(Debug, Clone)]
pub struct DotSendResult {
  pub reply: ProtocolReply,
  pub followup_meta: Option<DotFollowupMeta>,
  pub complete: bool,
}
#[derive(Debug, Default, PartialEq, Eq)]
pub struct RoomReplySnapshot {
  pub text: String,
  pub in_progress: bool,
  pub messages: Vec<DotRoomMessage>,
  pub media: Vec<GroupMediaAttachment>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DotQuotaSnapshot {
  pub summary: Option<String>,
  pub remaining_percent: Option<u8>,
  pub detail: Option<QuotaDetail>,
}

impl DotOAuthCredentials {
  pub fn to_session_info(&self) -> DotSessionInfo {
    DotSessionInfo {
      access_token: self.access_token.clone(),
      account_id: self.account_id.clone(),
      plan_type: self.plan_type.clone(),
      display_name: self.display_name.clone(),
      email: self.email.clone(),
      avatar_url: self.avatar_url.clone(),
    }
  }
}
pub fn has_dot_auth_cookie(cookie_header: &str) -> bool {
  for part in cookie_header.split(';') {
    let trimmed = part.trim();
    let Some((name, val)) = trimmed.split_once('=') else {
      continue;
    };
    let lower = name.trim().to_ascii_lowercase();
    if (lower.contains("next-auth.session-token")
      || lower.contains("authjs.session-token")
      || lower == "__secure-next-auth.session-token"
      || lower == "__secure-next-auth.session-token.0")
      && !val.trim().is_empty()
    {
      return true;
    }
  }
  false
}
fn now_ms() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}
pub fn decode_jwt_payload(jwt: &str) -> Option<Value> {
  let parts: Vec<&str> = jwt.trim().split('.').collect();
  if parts.len() < 2 {
    return None;
  }
  let payload_b64 = parts[1].trim();
  if payload_b64.is_empty() {
    return None;
  }
  let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
    .decode(payload_b64.as_bytes())
    .or_else(|_| {
      let std = payload_b64.replace('-', "+").replace('_', "/");
      let pad = (4 - (std.len() % 4)) % 4;
      base64::engine::general_purpose::STANDARD.decode(format!("{std}{}", "=".repeat(pad)).as_bytes())
    });
  let bytes = decoded.ok()?;
  serde_json::from_slice::<Value>(&bytes).ok()
}
pub fn parse_jwt_auth_claims(jwt: &str) -> (Option<String>, Option<String>) {
  let Some(val) = decode_jwt_payload(jwt) else {
    return (None, None);
  };
  let auth = val.get("https://api.openai.com/auth");
  let account_id = auth
    .and_then(|a| a.get("chatgpt_account_id"))
    .and_then(|v| v.as_str())
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .map(ToString::to_string);
  let plan_type = auth
    .and_then(|a| a.get("chatgpt_plan_type"))
    .and_then(|v| v.as_str())
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .map(ToString::to_string);
  (account_id, plan_type)
}
fn parse_jwt_profile_claims(jwt: &str) -> (Option<String>, Option<String>, Option<String>, Option<u64>) {
  let Some(val) = decode_jwt_payload(jwt) else {
    return (None, None, None, None);
  };
  let profile = val.get("https://api.openai.com/profile");
  let email = val
    .get("email")
    .or_else(|| profile.and_then(|p| p.get("email")))
    .and_then(|v| v.as_str())
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .map(|s| s.to_ascii_lowercase());
  let display_name = val
    .get("name")
    .or_else(|| profile.and_then(|p| p.get("name")))
    .and_then(|v| v.as_str())
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .map(ToString::to_string);
  let avatar_url = val
    .get("picture")
    .or_else(|| profile.and_then(|p| p.get("picture")))
    .and_then(|v| v.as_str())
    .map(str::trim)
    .filter(|s| s.starts_with("http://") || s.starts_with("https://") || s.starts_with("data:"))
    .map(ToString::to_string);
  let exp_ms = val.get("exp").and_then(|v| v.as_u64()).map(|s| s.saturating_mul(1000));
  (email, display_name, avatar_url, exp_ms)
}
pub fn credentials_from_tokens(
  access_token: String,
  refresh_token: Option<String>,
  id_token: Option<String>,
  expires_in_secs: Option<u64>,
) -> DotOAuthCredentials {
  let clean_access = access_token.trim().to_string();
  let (acc_a, plan_a) = parse_jwt_auth_claims(&clean_access);
  let (acc_id, plan_id) = id_token
    .as_deref()
    .map(parse_jwt_auth_claims)
    .unwrap_or((None, None));
  let (email_id, name_id, pic_id, _) = id_token
    .as_deref()
    .map(parse_jwt_profile_claims)
    .unwrap_or((None, None, None, None));
  let (email_a, name_a, pic_a, exp_a) = parse_jwt_profile_claims(&clean_access);
  let expires_at_ms = expires_in_secs
    .map(|secs| now_ms().saturating_add(secs.saturating_mul(1000)))
    .or(exp_a);
  DotOAuthCredentials {
    access_token: clean_access,
    refresh_token: refresh_token
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty()),
    id_token: id_token
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty()),
    account_id: acc_a.or(acc_id),
    plan_type: plan_a.or(plan_id),
    email: email_id.or(email_a),
    display_name: name_id.or(name_a),
    avatar_url: pic_id.or(pic_a),
    expires_at_ms,
  }
}
pub fn oauth_credentials_path(profile_dir: &Path) -> PathBuf {
  profile_dir.join("dot_oauth.json")
}
pub fn has_oauth_credentials(profile_dir: &Path) -> bool {
  load_oauth_credentials(profile_dir).is_some()
}
pub fn load_oauth_credentials(profile_dir: &Path) -> Option<DotOAuthCredentials> {
  let path = oauth_credentials_path(profile_dir);
  let bytes = fs::read(path).ok()?;
  let creds = serde_json::from_slice::<DotOAuthCredentials>(&bytes).ok()?;
  if creds.access_token.trim().is_empty() {
    None
  } else {
    Some(creds)
  }
}
pub fn save_oauth_credentials(
  profile_dir: &Path,
  creds: &DotOAuthCredentials,
) -> Result<(), String> {
  fs::create_dir_all(profile_dir).map_err(|e| format!("创建 Dot 凭据目录失败: {e}"))?;
  let path = oauth_credentials_path(profile_dir);
  let tmp = profile_dir.join(format!("dot_oauth.{}.tmp", Uuid::new_v4().simple()));
  let json = serde_json::to_vec_pretty(creds).map_err(|e| format!("序列化 Dot 凭据失败: {e}"))?;
  fs::write(&tmp, &json).map_err(|e| format!("写入 Dot 凭据失败: {e}"))?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
  }
  fs::rename(&tmp, &path).map_err(|e| {
    let _ = fs::remove_file(&tmp);
    format!("保存 Dot 凭据失败: {e}")
  })
}
pub fn clear_oauth_credentials(profile_dir: &Path) {
  let _ = fs::remove_file(oauth_credentials_path(profile_dir));
}
pub fn generate_pkce_pair() -> (String, String) {
  let mut verifier_bytes = [0u8; 32];
  rand::rngs::OsRng.fill_bytes(&mut verifier_bytes);
  let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(verifier_bytes);
  let digest = Sha256::digest(verifier.as_bytes());
  let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
  (verifier, challenge)
}
pub fn generate_oauth_state() -> String {
  let mut state_bytes = [0u8; 24];
  rand::rngs::OsRng.fill_bytes(&mut state_bytes);
  base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(state_bytes)
}
pub fn build_oauth_authorize_url(redirect_uri: &str, code_challenge: &str, state: &str) -> String {
  let mut u = Url::parse(&format!("{DOT_OAUTH_ISSUER}/oauth/authorize"))
    .expect("valid OpenAI OAuth authorize URL");
  u.query_pairs_mut()
    .append_pair("response_type", "code")
    .append_pair("client_id", DOT_OAUTH_CLIENT_ID)
    .append_pair("redirect_uri", redirect_uri)
    .append_pair("scope", DOT_OAUTH_SCOPE)
    .append_pair("code_challenge", code_challenge)
    .append_pair("code_challenge_method", "S256")
    .append_pair("id_token_add_organizations", "true")
    .append_pair("codex_cli_simplified_flow", "true")
    .append_pair("originator", "codex_cli_rs")
    .append_pair("state", state);
  u.to_string()
}
pub fn parse_manual_callback_input(raw: &str) -> Result<DotManualCallbackInput, String> {
  let trimmed = raw.trim();
  if trimmed.is_empty() {
    return Err("请输入回调 URL 或 Access Token".to_string());
  }
  if let Ok(u) = Url::parse(trimmed) {
    if u.scheme() == "http" || u.scheme() == "https" {
      let mut code: Option<String> = None;
      let mut state: Option<String> = None;
      let mut err_desc: Option<String> = None;
      for (k, v) in u.query_pairs() {
        if k == "code" && !v.trim().is_empty() {
          code = Some(v.trim().to_string());
        } else if k == "state" && !v.trim().is_empty() {
          state = Some(v.trim().to_string());
        } else if (k == "error_description" || k == "error") && !v.trim().is_empty() {
          err_desc = Some(v.trim().to_string());
        }
      }
      if let Some(c) = code {
        return Ok(DotManualCallbackInput::AuthCode { code: c, state });
      }
      if let Some(desc) = err_desc {
        return Err(format!("OpenAI 授权返回错误: {desc}"));
      }
    }
  }
  let stripped = trimmed
    .strip_prefix("Bearer ")
    .or_else(|| trimmed.strip_prefix("bearer "))
    .unwrap_or(trimmed)
    .trim();
  let segs: Vec<&str> = stripped.split('.').collect();
  if segs.len() == 3 && !segs.iter().any(|s| s.is_empty()) && decode_jwt_payload(stripped).is_some() {
    return Ok(DotManualCallbackInput::AccessToken(stripped.to_string()));
  }
  Err("未识别到有效的回调 URL（含 ?code=）或 OpenAI Access Token".to_string())
}

pub async fn exchange_oauth_code(
  _proxy_url: Option<&Url>,
  _code: &str,
  _code_verifier: &str,
  _redirect_uri: &str,
) -> Result<DotOAuthCredentials, String> {
  Err(REMOVED_MSG.to_string())
}

pub async fn resolve_session_info(
  _profile_dir: &Path,
  _proxy_url: Option<&Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<DotSessionInfo> {
  fallback()
}

pub async fn fetch_dot_avatar_data_url(
  _proxy_url: Option<&Url>,
  _session: &DotSessionInfo,
  _bound_thread_url: Option<&str>,
) -> Option<String> {
  None
}

/// 额度快照返回全空：调用方据此清掉存量额度展示，不影响登录态。
pub async fn fetch_dot_quota(
  _proxy_url: Option<&Url>,
  _session: &DotSessionInfo,
) -> DotQuotaSnapshot {
  DotQuotaSnapshot {
    summary: None,
    remaining_percent: None,
    detail: None,
  }
}

pub async fn poll_room_dot_messages(
  _profile_dir: &Path,
  _proxy_url: Option<&Url>,
  _cookie_header: &str,
  _meta: &DotFollowupMeta,
  _confirm_request: bool,
) -> ProtocolOutcome<RoomReplySnapshot> {
  fallback()
}

pub async fn send_and_stream_reply_with_meta(
  _profile_dir: &Path,
  _proxy_url: Option<&Url>,
  _cookie_header: &str,
  _prompt: &str,
  _bound_thread_url: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _group_checkpoint: Option<SubmissionCheckpoint<'_, Option<DotFollowupMeta>>>,
  _await_dispatch: bool,
) -> ProtocolOutcome<DotSendResult> {
  fallback()
}

pub async fn send_and_stream_reply_with_profile(
  _profile_dir: &Path,
  _proxy_url: Option<&Url>,
  _cookie_header: &str,
  _prompt: &str,
  _bound_thread_url: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}
