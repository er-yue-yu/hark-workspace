//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::platform::ImportedCookieSpec;
use crate::protocol_client::{ProtocolOutcome, ProtocolReply};
use crate::storage::QuotaDetail;

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}
#[derive(Debug, Clone)]
pub struct XiaodouAccountStatus {
  #[allow(dead_code)]
  pub user_id: String,
  pub name: Option<String>,
  pub mobile: Option<String>,
  pub avatar_url: Option<String>,
  #[allow(dead_code)]
  pub bot_id: String,
  pub quota_text: Option<String>,
  pub quota_percent: Option<u8>,
  pub quota_detail: Option<QuotaDetail>,
}
pub fn extract_xiaodou_session(cookie_header: &str) -> Option<String> {
  for key in ["sessionid", "sid_tt", "sessionid_ss"] {
    for part in cookie_header.split(';') {
      let trimmed = part.trim();
      if let Some((k, v)) = trimmed.split_once('=') {
        if k.trim().eq_ignore_ascii_case(key) {
          let val = v.trim().trim_matches('"').trim();
          if !val.is_empty() {
            return Some(val.to_string());
          }
        }
      }
    }
  }
  None
}

pub async fn fetch_account_status(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<XiaodouAccountStatus> {
  fallback()
}

pub async fn send_and_stream_reply(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _clear_context: bool,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _checkpoint: Option<crate::protocol_client::SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

#[allow(clippy::too_many_arguments)]
pub async fn send_and_stream_reply_in_channel(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _clear_context: bool,
  _bound_thread_url: Option<&str>,
  _create_dedicated_channel: bool,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _checkpoint: Option<crate::protocol_client::SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}
#[derive(Debug, Clone)]
pub struct XiaodouQrSession {
  pub token: String,
  pub qr_data_url: String,
  pub expire_time: i64,
}
#[derive(Debug, Clone)]
pub enum XiaodouQrPollOutcome {
  New,
  Scanned,
  Confirmed { cookies: Vec<ImportedCookieSpec> },
  Expired,
  Refused,
  Error(String),
}
pub fn collect_missing_xiaodou_root_cookies(cookies: &[ImportedCookieSpec]) -> Vec<ImportedCookieSpec> {
  use std::collections::HashSet;

  let mut existing_root_names: HashSet<String> = HashSet::new();
  for c in cookies {
    let name = c.name.trim();
    if name.is_empty() {
      continue;
    }
    let dom = c.domain.trim().to_ascii_lowercase();
    if dom == ".doubao.com" || dom == "doubao.com" || dom == "www.doubao.com" {
      existing_root_names.insert(name.to_ascii_lowercase());
    }
  }

  let mut added_names: HashSet<String> = HashSet::new();
  let mut out: Vec<ImportedCookieSpec> = Vec::new();
  for c in cookies {
    let name = c.name.trim();
    if name.is_empty() || c.value.is_empty() {
      continue;
    }
    let bare = c.domain.trim().trim_start_matches('.').to_ascii_lowercase();
    if bare != "doubao.com" && !bare.ends_with(".doubao.com") {
      continue;
    }
    let key = name.to_ascii_lowercase();
    if existing_root_names.contains(&key) || !added_names.insert(key) {
      continue;
    }
    let mut cloned = c.clone();
    cloned.domain = ".doubao.com".to_string();
    cloned.path = "/".to_string();
    out.push(cloned);
  }
  out
}

pub async fn create_qr_login(
  _proxy_url: Option<&url::Url>,
) -> Result<XiaodouQrSession, String> {
  Err(REMOVED_MSG.to_string())
}

pub async fn poll_qr_login(
  _proxy_url: Option<&url::Url>,
  _token: &str,
) -> XiaodouQrPollOutcome {
  XiaodouQrPollOutcome::Error(REMOVED_MSG.to_string())
}
#[derive(Debug, Clone)]
pub struct XiaodouSmsSendResult {
  pub retry_after_secs: u64,
  pub session_cookies: Vec<ImportedCookieSpec>,
}
#[derive(Debug, Clone)]
pub struct XiaodouSmsLoginResult {
  pub cookies: Vec<ImportedCookieSpec>,
}

pub async fn send_sms_code(
  _proxy_url: Option<&url::Url>,
  _raw_mobile: &str,
) -> Result<XiaodouSmsSendResult, String> {
  Err(REMOVED_MSG.to_string())
}

pub async fn verify_sms_login(
  _proxy_url: Option<&url::Url>,
  _raw_mobile: &str,
  _raw_code: &str,
  _pre_cookies: &[ImportedCookieSpec],
) -> Result<XiaodouSmsLoginResult, String> {
  Err(REMOVED_MSG.to_string())
}
