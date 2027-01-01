//! 精简版 stub：协议直连已移除。
//!
//! 只保留外部调用方用到的签名、类型与纯本地解析/持久化函数；
//! 所有原本发网络请求的入口一律返回 `ProtocolOutcome::FallbackWebView`
//! （或等价的非登出语义），绝不返回 `NeedsAuth`，避免把账号误判为登出。

use crate::protocol_client::{DirectUploadAttachment, ProtocolOutcome, ProtocolReply, SubmissionCheckpoint};
use crate::storage::{DirectApprovalRequest, QuotaDetail};
use std::collections::HashSet;

const REMOVED_MSG: &str = "协议直连已移除（精简版）";

fn fallback<T>() -> ProtocolOutcome<T> {
  ProtocolOutcome::FallbackWebView(REMOVED_MSG.to_string())
}
#[derive(Debug, Clone)]
pub struct MuseAccountStatus {
  pub quota_text: Option<String>,
  pub quota_percent: Option<u8>,
  pub quota_detail: Option<QuotaDetail>,
}

pub async fn auth_check(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<bool> {
  fallback()
}

pub async fn fetch_account_status(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
) -> ProtocolOutcome<MuseAccountStatus> {
  fallback()
}

/// 精简版没有协议会话缓存，恒为无操作。
pub fn invalidate_account_caches(_account_uuid: &str) {}
pub struct MuseInlineAutoApprove<'a> {
  pub enabled: &'a std::sync::atomic::AtomicBool,
  pub max_rounds: usize,
  pub pick_decision: &'a (dyn Fn(&DirectApprovalRequest) -> Option<String> + Send + Sync),
}

#[cfg_attr(not(desktop), allow(dead_code))]
pub async fn send_and_stream_reply(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

pub async fn send_and_stream_reply_with_auto_approve(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _auto_approve: Option<&MuseInlineAutoApprove<'_>>,
  _checkpoint: Option<SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}
pub const BRAIN_SIDE_CHAT_TITLE: &str = "叠号内置大脑旁聊";

pub async fn send_side_chat_prompt(
  _account_uuid: &str,
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}
pub fn format_muse_session_thread_url(session_id: &str) -> String {
  format!("muse://session/{}", session_id.trim())
}
pub fn parse_muse_session_id_from_thread_url(thread_url: &str) -> Option<String> {
  let trimmed = thread_url.trim();
  if trimmed.is_empty() {
    return None;
  }
  if let Some(rest) = trimmed.strip_prefix("muse://session/") {
    let sid = rest.split(['?', '#']).next().unwrap_or("").trim();
    if !sid.is_empty() {
      return Some(sid.to_string());
    }
    return None;
  }
  let parsed = url::Url::parse(trimmed).ok()?;
  for (k, v) in parsed.query_pairs() {
    if matches!(k.as_ref(), "session_id" | "session" | "sid") {
      let sid = v.trim();
      if !sid.is_empty() {
        return Some(sid.to_string());
      }
    }
  }
  let segs: Vec<&str> = parsed
    .path_segments()
    .map(|s| s.filter(|p| !p.is_empty()).collect())
    .unwrap_or_default();
  if segs.len() >= 2 && matches!(segs[0], "session" | "sessions" | "chat" | "c" | "s") {
    let sid = segs[1].trim();
    if !sid.is_empty() {
      return Some(sid.to_string());
    }
  }
  None
}

#[allow(clippy::too_many_arguments)]
pub async fn send_group_session_stream_reply(
  _account_uuid: &str,
  _group_title: &str,
  _bound_thread_url: Option<&str>,
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _auto_approve: Option<&MuseInlineAutoApprove<'_>>,
  _checkpoint: Option<SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

#[allow(clippy::too_many_arguments)]
pub async fn send_side_chat_stream_reply(
  _account_uuid: &str,
  _title: &str,
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _prompt: &str,
  _attachments: &[DirectUploadAttachment],
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
  _auto_approve: Option<&MuseInlineAutoApprove<'_>>,
  _checkpoint: Option<SubmissionCheckpoint<'_, bool>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

pub async fn resolve_approval_and_resume_in_session(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _session_id: Option<&str>,
  _approval_id: &str,
  _decision: &str,
  _expected_message_revision: Option<i64>,
  _allow_always_scope: Option<&str>,
  _extra_ignored_ids: Option<&HashSet<String>>,
  _progress_tx: Option<tokio::sync::mpsc::UnboundedSender<String>>,
) -> ProtocolOutcome<ProtocolReply> {
  fallback()
}

/// 返回 `Ok(0)`：没有待审批项可处理，调用方不会报错或登出。
pub async fn poll_and_decide_pending_approvals<F>(
  _proxy_url: Option<&url::Url>,
  _cookie_header: &str,
  _pick_decision: F,
) -> Result<usize, String>
where
  F: Fn(&DirectApprovalRequest) -> Option<String>,
{
  Ok(0)
}
