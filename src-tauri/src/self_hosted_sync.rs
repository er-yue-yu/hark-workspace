use crate::providers::ProviderId;
use crate::storage::{GroupChatMessage, GroupChatRecord, NoteRecord};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
#[cfg(mobile)]
use std::sync::Mutex as StdMutex;
use std::sync::OnceLock;
use tauri::AppHandle;
use url::Url;

// Slim fork: 自建实时同步的网络运行时（HTTP/WS/事件推送拉取）已删除。
// 本文件只保留仍被引用的最小类型（SyncEventPayload 喂给 no-op 推送、
// SelfHostedSyncStatus 快照字段）与本机设备身份/名称工具。

const RAW_OFFICIAL_SERVER_URL: &str = match option_env!("DIEHAO_SERVER_URL") {
  Some(v) => v,
  None => "",
};

pub fn official_server_url() -> Option<String> {
  let clean = RAW_OFFICIAL_SERVER_URL.trim().trim_end_matches('/');
  if clean.starts_with("https://") || clean.starts_with("http://") {
    Some(clean.to_string())
  } else {
    None
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SyncEventPayload {
  GroupUpsert {
    group: GroupChatRecord,
  },
  GroupMessageUpsert {
    #[serde(rename = "groupId")]
    group_id: String,
    message: GroupChatMessage,
  },
  GroupDelete {
    #[serde(rename = "groupId")]
    group_id: String,
    #[serde(rename = "deletedAtMs")]
    deleted_at_ms: u64,
  },
  DirectMessageUpsert {
    #[serde(rename = "providerId")]
    provider_id: ProviderId,
    #[serde(rename = "accountUuid")]
    account_uuid: String,
    #[serde(default, rename = "threadUrl")]
    thread_url: Option<String>,
    message: GroupChatMessage,
  },
  NoteUpsert {
    note: NoteRecord,
  },
  NoteDelete {
    #[serde(rename = "noteId")]
    note_id: String,
    #[serde(rename = "deletedAtMs")]
    deleted_at_ms: u64,
  },
  RemoteHostPresence {
    #[serde(rename = "deviceId")]
    device_id: String,
    #[serde(rename = "deviceName")]
    device_name: String,
    platform: String,
    #[serde(rename = "remoteControlEnabled")]
    remote_control_enabled: bool,
    #[serde(default, rename = "hostedAgentIds")]
    hosted_agent_ids: Vec<String>,
    #[serde(rename = "updatedAtMs")]
    updated_at_ms: u64,
  },
  RemoteTaskDispatch {
    #[serde(rename = "targetDeviceId")]
    target_device_id: String,
    #[serde(rename = "sourceDeviceId")]
    source_device_id: String,
    #[serde(rename = "providerId")]
    provider_id: ProviderId,
    #[serde(rename = "accountUuid")]
    account_uuid: String,
    #[serde(rename = "userMsgId")]
    user_msg_id: String,
    #[serde(rename = "assistantMsgId")]
    assistant_msg_id: String,
    content: String,
    #[serde(default)]
    attachments: Vec<crate::protocol_client::DirectUploadAttachment>,
    #[serde(rename = "createdAtMs")]
    created_at_ms: u64,
  },
  RemoteApprovalDecision {
    #[serde(rename = "targetDeviceId")]
    target_device_id: String,
    #[serde(rename = "providerId")]
    provider_id: ProviderId,
    #[serde(rename = "accountUuid")]
    account_uuid: String,
    #[serde(rename = "msgId")]
    msg_id: String,
    #[serde(rename = "approvalId")]
    approval_id: String,
    decision: String,
  },
  RemoteTaskCancel {
    #[serde(rename = "targetDeviceId")]
    target_device_id: String,
    #[serde(rename = "providerId")]
    provider_id: ProviderId,
    #[serde(rename = "accountUuid")]
    account_uuid: String,
    #[serde(rename = "msgId")]
    msg_id: String,
  },
  RemoteToolCall {
    #[serde(rename = "callId")]
    call_id: String,
    #[serde(rename = "targetDeviceId")]
    target_device_id: String,
    #[serde(rename = "sourceDeviceId")]
    source_device_id: String,
    tool: String,
    args: serde_json::Value,
    #[serde(rename = "callerName")]
    caller_name: String,
    #[serde(rename = "approvedByUser")]
    approved_by_user: bool,
  },
  RemoteToolResult {
    #[serde(rename = "callId")]
    call_id: String,
    #[serde(rename = "targetDeviceId")]
    target_device_id: String,
    #[serde(rename = "sourceDeviceId")]
    source_device_id: String,
    ok: bool,
    text: String,
    #[serde(rename = "screenshotJpegB64")]
    screenshot_jpeg_b64: Option<String>,
    #[serde(rename = "outboundFileName")]
    outbound_file_name: Option<String>,
    #[serde(rename = "outboundFileBlobSha256")]
    outbound_file_blob_sha256: Option<String>,
    #[serde(rename = "outboundFileMime")]
    outbound_file_mime: Option<String>,
    #[serde(rename = "outboundFileSizeBytes")]
    outbound_file_size_bytes: Option<u64>,
  },
}



#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SelfHostedSyncStatus {
  pub connected: bool,
  pub connecting: bool,
  pub latest_seq: u64,
  pub last_error: Option<String>,
}

pub fn same_server_origin(a: &str, b: &str) -> bool {
  let Ok(ua) = Url::parse(a.trim()) else {
    return false;
  };
  let Ok(ub) = Url::parse(b.trim()) else {
    return false;
  };
  ua.scheme().eq_ignore_ascii_case(ub.scheme())
    && ua
      .host_str()
      .zip(ub.host_str())
      .is_some_and(|(ha, hb)| ha.eq_ignore_ascii_case(hb))
    && ua.port_or_known_default() == ub.port_or_known_default()
}


static STABLE_HW_ID_CACHE: OnceLock<Option<String>> = OnceLock::new();
static DESKTOP_DEVICE_NAME_CACHE: OnceLock<String> = OnceLock::new();
#[cfg(mobile)]
static MOBILE_DEVICE_IDENTITY_CACHE: StdMutex<Option<(String, String)>> = StdMutex::new(None);

fn format_stable_device_id(prefix: &str, seed: &str) -> String {
  let mut hasher = Sha256::new();
  hasher.update(b"diehao-dev-v1:");
  hasher.update(prefix.as_bytes());
  hasher.update(b":");
  hasher.update(seed.trim().as_bytes());
  let digest = hasher.finalize();
  let mut hex = String::with_capacity(24);
  for b in &digest[..12] {
    hex.push_str(&format!("{b:02x}"));
  }
  format!("dev_{prefix}_{hex}")
}

#[cfg(target_os = "macos")]
fn read_platform_hardware_seed() -> Option<(&'static str, String)> {
  let out = std::process::Command::new("ioreg")
    .args(["-rd1", "-c", "IOPlatformExpertDevice"])
    .output()
    .ok()?;
  if !out.status.success() {
    return None;
  }
  let stdout = String::from_utf8_lossy(&out.stdout);
  for line in stdout.lines() {
    if !line.contains("IOPlatformUUID") {
      continue;
    }
    if let Some((_, rhs)) = line.split_once('=') {
      let cleaned = rhs
        .trim()
        .trim_matches('"')
        .trim()
        .to_ascii_lowercase();
      if cleaned.len() >= 8 {
        return Some(("mac", cleaned));
      }
    }
  }
  None
}

#[cfg(windows)]
fn read_platform_hardware_seed() -> Option<(&'static str, String)> {
  use std::os::windows::process::CommandExt;
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;
  let out = std::process::Command::new("reg")
    .args([
      "query",
      r"HKLM\SOFTWARE\Microsoft\Cryptography",
      "/v",
      "MachineGuid",
    ])
    .creation_flags(CREATE_NO_WINDOW)
    .output()
    .ok()?;
  if !out.status.success() {
    return None;
  }
  let stdout = String::from_utf8_lossy(&out.stdout);
  for line in stdout.lines() {
    if !line.contains("MachineGuid") {
      continue;
    }
    if let Some(val) = line.split_whitespace().last() {
      let cleaned = val.trim().to_ascii_lowercase();
      if cleaned.len() >= 8 {
        return Some(("win", cleaned));
      }
    }
  }
  None
}

#[cfg(all(not(target_os = "macos"), not(windows), not(mobile)))]
fn read_platform_hardware_seed() -> Option<(&'static str, String)> {
  for path in ["/etc/machine-id", "/var/lib/dbus/machine-id"] {
    if let Ok(raw) = std::fs::read_to_string(path) {
      let cleaned = raw.trim().to_ascii_lowercase();
      if cleaned.len() >= 8 {
        return Some(("lin", cleaned));
      }
    }
  }
  None
}

#[cfg(mobile)]
fn read_platform_hardware_seed() -> Option<(&'static str, String)> {
  None
}

pub fn stable_hardware_device_id() -> Option<String> {
  if let Some(cached) = STABLE_HW_ID_CACHE.get() {
    if cached.is_some() {
      return cached.clone();
    }
  }
  let computed = read_platform_hardware_seed().map(|(prefix, seed)| format_stable_device_id(prefix, &seed));
  if computed.is_some() {
    let _ = STABLE_HW_ID_CACHE.set(computed.clone());
    return computed;
  }
  #[cfg(mobile)]
  if let Ok(guard) = MOBILE_DEVICE_IDENTITY_CACHE.lock() {
    if let Some((id, _)) = guard.as_ref() {
      if id.trim().len() >= 8 {
        return Some(id.trim().to_string());
      }
    }
  }
  None
}

fn read_desktop_os_device_name() -> String {
  #[cfg(target_os = "macos")]
  {
    for key in ["ComputerName", "LocalHostName"] {
      if let Ok(out) = std::process::Command::new("scutil").args(["--get", key]).output() {
        if out.status.success() {
          let name = String::from_utf8_lossy(&out.stdout).trim().to_string();
          if !name.is_empty() {
            return name;
          }
        }
      }
    }
    if let Ok(host) = std::env::var("HOSTNAME") {
      let clean = host.trim().trim_end_matches(".local").trim();
      if !clean.is_empty() {
        return clean.to_string();
      }
    }
    return "macOS".to_string();
  }
  #[cfg(windows)]
  {
    if let Ok(host) = std::env::var("COMPUTERNAME") {
      let clean = host.trim();
      if !clean.is_empty() {
        return clean.to_string();
      }
    }
    return "Windows".to_string();
  }
  #[cfg(all(not(target_os = "macos"), not(windows), not(mobile)))]
  {
    if let Ok(raw) = std::fs::read_to_string("/etc/hostname") {
      let clean = raw.trim();
      if !clean.is_empty() {
        return clean.to_string();
      }
    }
    if let Ok(host) = std::env::var("HOSTNAME") {
      let clean = host.trim();
      if !clean.is_empty() {
        return clean.to_string();
      }
    }
    return "Linux".to_string();
  }
  #[cfg(mobile)]
  {
    match crate::platform::current_platform_name() {
      "android" => "Android".to_string(),
      "ios" => "iOS".to_string(),
      _ => "Mobile".to_string(),
    }
  }
}

pub fn default_device_name() -> String {
  #[cfg(mobile)]
  if let Ok(guard) = MOBILE_DEVICE_IDENTITY_CACHE.lock() {
    if let Some((_, name)) = guard.as_ref() {
      let clean = name.trim();
      if !clean.is_empty() {
        return clean.to_string();
      }
    }
  }
  DESKTOP_DEVICE_NAME_CACHE
    .get_or_init(read_desktop_os_device_name)
    .clone()
}

pub async fn resolve_stable_device_identity(app: &AppHandle, fallback_id: &str) -> (String, String) {
  #[cfg(mobile)]
  {
    if let Ok(ident) = crate::platform::mobile::get_device_identity(app).await {
      let id = ident.device_id.trim().to_string();
      let name = ident.device_name.trim().to_string();
      let resolved_id = if id.len() >= 8 {
        id
      } else {
        fallback_id.to_string()
      };
      let resolved_name = if !name.is_empty() {
        name
      } else {
        default_device_name()
      };
      if let Ok(mut guard) = MOBILE_DEVICE_IDENTITY_CACHE.lock() {
        *guard = Some((resolved_id.clone(), resolved_name.clone()));
      }
      return (resolved_id, resolved_name);
    }
  }
  #[cfg(not(mobile))]
  let _ = app;
  let id = stable_hardware_device_id().unwrap_or_else(|| fallback_id.to_string());
  let name = default_device_name();
  (id, name)
}

