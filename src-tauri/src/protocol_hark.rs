//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::protocol_client::{
  DirectUploadAttachment, ProtocolOutcome, ProtocolReply, SubmissionCheckpoint,
};
use crate::storage::QuotaDetail;

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}
#[derive(Debug, Clone)]
pub struct HarkAccountStatus {
  pub email: Option<String>,
  pub name: Option<String>,
  pub quota_text: Option<String>,
  pub quota_percent: Option<u8>,
  pub quota_detail: Option<QuotaDetail>,
}

pub async fn check_session(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<bool> {
  fallback()
}

pub async fn fetch_account_status(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<HarkAccountStatus> {
  fallback()
}
pub fn parse_hark_cid_from_thread_url(raw: &str) -> Option<String> {
  let trimmed = raw.trim();
  if trimmed.is_empty() {
    return None;
  }
  if let Ok(u) = url::Url::parse(trimmed) {
    if let Some(cid) = u
      .query_pairs()
      .find(|(k, _)| k == "cid" || k == "conversationId")
      .map(|(_, v)| v.trim().to_string())
      .filter(|s| !s.is_empty())
    {
      return Some(cid);
    }
    if let Some(mut segs) = u.path_segments() {
      while let Some(seg) = segs.next() {
        if matches!(seg, "chat" | "c" | "conversations") {
          if let Some(id) = segs.next().map(str::trim).filter(|s| !s.is_empty()) {
            if id != "main" && id != "new" {
              return Some(id.to_string());
            }
          }
        }
      }
    }
    return None;
  }
  if !trimmed.contains('/') && !trimmed.contains(' ') {
    return Some(trimmed.to_string());
  }
  None
}

pub async fn send_and_poll_reply(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _timezone: Option<&str>,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _bound_thread_url: Option<&str>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _checkpoint: Option<SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

pub async fn resolve_approval_and_resume(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _conversation_id: &str,
  _dispatch_id: &str,
  _request_id: &str,
  _decision_value: &str,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HarkPkceStart {
  pub verifier: String,
  pub nonce: String,
}
#[derive(Debug, Clone)]
pub struct HarkSocialOAuthStart {
  pub browser_url: String,
  pub region: Option<String>,
  pub pkce: HarkPkceStart,
}
pub fn generate_hark_pkce() -> HarkPkceStart {
  use base64::Engine as _;
  use rand::RngCore as _;
  use sha2::Digest as _;

  let mut bytes = [0u8; 32];
  rand::thread_rng().fill_bytes(&mut bytes);
  let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
  let digest = sha2::Sha256::digest(verifier.as_bytes());
  let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
  HarkPkceStart {
    verifier,
    nonce: format!("pkce.{challenge}"),
  }
}
pub fn build_hark_callback_url(nonce: &str, loopback_port: Option<u16>) -> Result<String, String> {
  let mut cb = url::Url::parse("hark-desktop://sign-in")
    .map_err(|e| format!("构造 Hark 回调地址失败: {e}"))?;
  {
    let mut qp = cb.query_pairs_mut();
    qp.append_pair("nonce", nonce);
    if let Some(port) = loopback_port {
      qp.append_pair("loopback_port", &port.to_string());
    }
  }
  Ok(cb.to_string())
}
#[cfg(mobile)]
pub fn parse_hark_callback_url(callback_url: &str) -> Option<crate::platform::HarkOAuthCallbackPayload> {
  let parsed = url::Url::parse(callback_url.trim()).ok()?;
  if !parsed.scheme().eq_ignore_ascii_case("hark-desktop") {
    return None;
  }
  let mut payload = crate::platform::HarkOAuthCallbackPayload::default();
  for (k, v) in parsed.query_pairs() {
    let val = v.trim();
    if val.is_empty() {
      continue;
    }
    match k.as_ref() {
      "nonce" => payload.nonce = Some(val.to_string()),
      "code" => payload.code = Some(val.to_string()),
      "region" | "hark_region" => payload.region = Some(val.to_string()),
      "cookie" => payload.cookie = Some(val.to_string()),
      "error" | "error_description" if payload.error.is_none() => {
        payload.error = Some(val.to_string())
      }
      _ => {}
    }
  }
  if payload.code.is_none() && payload.cookie.is_none() && payload.error.is_none() {
    return None;
  }
  Some(payload)
}

pub async fn start_hark_desktop_oauth(
  _proxy_url: Option<&url::Url>,
  _provider: &str,
  _loopback_port: Option<u16>,
) -> Result<HarkSocialOAuthStart, String> {
  Err(REMOVED_MSG.to_string())
}

pub async fn redeem_hark_desktop_code(
  _proxy_url: Option<&url::Url>,
  _code: &str,
  _verifier: &str,
  _region: Option<&str>,
) -> Result<String, String> {
  Err(REMOVED_MSG.to_string())
}
