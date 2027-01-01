//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::protocol_client::{DirectUploadAttachment, ProtocolOutcome, ProtocolReply};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}

const GEMINI_ROTATED_COOKIE_FILE: &str = "gemini_rotated_cookie.json";
const GEMINI_AUTH_USER_FILE: &str = "gemini_auth_user.json";
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GeminiRotateOutcome {
  Rotated(String),
  Unchanged,
  AuthFailed(String),
  RateLimited,
  TransientError(String),
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedGeminiAuthUser {
  psid_hash: String,
  auth_user: u32,
}
#[derive(Debug, Clone)]
pub struct GeminiSessionInfo {
  pub snlm0e: String,
  pub bl: String,
  pub fsid: String,
  pub email: Option<String>,
  pub display_name: Option<String>,
  pub avatar_url: Option<String>,
  pub cookie_header: String,
  pub auth_user: Option<u32>,
}

/// 精简版没有协议会话缓存，恒为无操作。
pub fn invalidate_account_caches(_account_uuid: &str) {}

/// 精简版不做 Cookie 轮换保活：恒报「已暂停」，让保活 tick 直接跳过该账号，
/// 而不是走 AuthFailed 的登出/退避路径。
pub fn is_keepalive_paused(_account_uuid: &str) -> bool {
  true
}

pub fn reset_keepalive_backoff(_account_uuid: &str) {}
pub fn extract_auth_user_from_url(raw: &str) -> Option<u32> {
  let parsed = url::Url::parse(raw).ok()?;
  let mut segs = parsed.path_segments()?;
  if segs.next() == Some("u") {
    let idx = segs.next()?.parse::<u32>().ok()?;
    if idx > 0 {
      return Some(idx);
    }
  }
  None
}
pub fn save_persisted_auth_user_for_psid(
  profile_dir: &Path,
  psid_value: &str,
  auth_user: Option<u32>,
) {
  let final_path = profile_dir.join(GEMINI_AUTH_USER_FILE);
  let Some(idx) = auth_user.filter(|&n| n > 0) else {
    let _ = std::fs::remove_file(&final_path);
    return;
  };
  let clean_psid = psid_value.trim();
  if clean_psid.is_empty() {
    return;
  }
  if std::fs::create_dir_all(profile_dir).is_err() {
    return;
  }
  let digest = Sha256::digest(clean_psid.as_bytes());
  let payload = PersistedGeminiAuthUser {
    psid_hash: format!("{digest:x}"),
    auth_user: idx,
  };
  let Ok(serialized) = serde_json::to_string_pretty(&payload) else {
    return;
  };
  let tmp_path = profile_dir.join(format!("{GEMINI_AUTH_USER_FILE}.tmp"));
  if std::fs::write(&tmp_path, serialized.as_bytes()).is_ok() {
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
    }
    let _ = std::fs::rename(&tmp_path, &final_path);
  }
}

pub fn clear_persisted_state(profile_dir: &Path, account_uuid: &str) {
  invalidate_account_caches(account_uuid);
  reset_keepalive_backoff(account_uuid);
  let _ = std::fs::remove_file(profile_dir.join(GEMINI_ROTATED_COOKIE_FILE));
}
pub fn extract_cookie_value(cookie_header: &str, name: &str) -> Option<String> {
  for part in cookie_header.split(';') {
    let trimmed = part.trim();
    if let Some((k, v)) = trimmed.split_once('=') {
      if k.trim() == name {
        let val = v.trim().trim_matches('"').trim();
        if !val.is_empty() {
          return Some(val.to_string());
        }
      }
    }
  }
  None
}
pub fn has_gemini_auth_cookie(cookie_header: &str) -> bool {
  extract_cookie_value(cookie_header, "__Secure-1PSID").is_some()
}

/// 返回 `Unchanged`：不轮换、也不报 AuthFailed，绝不触发登出。
pub async fn keepalive_rotate_once(
  _profile_dir: &Path,
  _account_uuid: &str,
  _proxy_url: Option<&url::Url>,
  _raw_cookie_header: &str,
) -> GeminiRotateOutcome {
  GeminiRotateOutcome::Unchanged
}

pub async fn resolve_session_info(
  _profile_dir: &Path,
  _account_uuid: &str,
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _force_refresh: bool,
) -> ProtocolOutcome<GeminiSessionInfo> {
  fallback()
}

pub async fn send_and_stream_reply(
  _profile_dir: &Path,
  _account_uuid: &str,
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _bound_thread_url: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

/// 精简版 stub：不再扫描系统浏览器资料库抓 Cookie。
/// 登录改走浏览器扩展 bridge / WebView；monitor 恒为空，
/// `poll` 恒返回 `Ok(None)`，调用方的 bridge 路径与超时提示保持原样。
#[cfg(desktop)]
pub mod desktop_browser_login {
  /// 系统浏览器登录页地址（仅供 bridge 在浏览器中打开，不发协议请求）。
  pub const GEMINI_BROWSER_LOGIN_URL: &str =
    "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fgemini.google.com%2Fapp";

  #[derive(Debug, Clone)]
  pub struct CapturedGeminiBrowserCookies {
    pub cookies_json: String,
    pub psid: String,
    pub auth_user: Option<u32>,
  }

  /// 纯本地解析：判断 Cookie JSON 数组里是否有非空的 __Secure-1PSIDTS。
  pub fn cookies_json_has_psidts(raw: &str) -> bool {
    let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(raw) else {
      return false;
    };
    arr.iter().any(|item| {
      item.get("name").and_then(serde_json::Value::as_str) == Some("__Secure-1PSIDTS")
        && item
          .get("value")
          .and_then(serde_json::Value::as_str)
          .is_some_and(|v| !v.trim().is_empty())
    })
  }

  pub struct SystemBrowserLoginMonitor;

  impl SystemBrowserLoginMonitor {
    pub async fn capture_baseline() -> Self {
      Self
    }

    pub fn has_monitorable_browsers(&self) -> bool {
      false
    }

    pub async fn poll(&mut self) -> Result<Option<CapturedGeminiBrowserCookies>, String> {
      Ok(None)
    }
  }
}
