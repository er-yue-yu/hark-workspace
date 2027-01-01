// 空间版前端 ↔ Stack 真后端适配层。
// 空间 app.ts 只认自己的数据模型（PROVIDERS/NODES/SUBS/ACCOUNTS/CHATS/
// TODOS/NOTES/DOWNLOADS/SETTINGS/state），这里提供命令/事件/本地键与
// provider 映射，snapshot→空间模型的组装在 app.ts 末尾的适配段。
// 后端接口不动：只调现有 Tauri 命令与 manager-state-changed 事件。
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ManagerSnapshot } from "../types";

/** main.ts 暴露的桥接：现有弹窗（备份迁移等）与未读/几何协调。 */
export interface StackSpaceBridge {
  openAdd(providerId: string): void;
  openSync(): void;
  openProxyPool(): void;
  openCreateGroup(): void;
  openCustomProvider(): void;
  openExternalAgents(): void;
  openAccountSettings(providerId: string, uuid: string): void;
  openRemoveAccount(providerId: string, uuid: string): void;
  clearUnread(key: string): void;
  touch(key: string): void;
  setOverlayActive(active: boolean): void;
  syncGeometry(): void;
  isModalOpen(): boolean;
}

export function bridge(): StackSpaceBridge | null {
  return (
    (window as unknown as { __stackspaceBridge?: StackSpaceBridge })
      .__stackspaceBridge ?? null
  );
}

/** 真 providerId → 空间 prov。空间只有 5 平台+群聊+API/CLI 图标，
 *  其余真平台（hark/cue/dot/grok/xiaodou/自定义）归 ext，tag 显示真名。 */
const PROV_BY_PROVIDER: Record<string, string> = {
  muse: "Muse",
  hark: "hark",
  chatgpt: "gpt",
  gpt: "gpt",
  openai: "gpt",
  gemini: "gemini",
  deepseek: "ds",
  doubao: "doubao",
};

/** 空间 prov → 真 providerId（新增账号用）。 */
const PROVIDER_BY_PROV: Record<string, string> = {
  Muse: "muse",
  hark: "hark",
  gpt: "chatgpt",
  gemini: "gemini",
  ds: "deepseek",
  doubao: "doubao",
};

export function provOf(providerId: string): string {
  return PROV_BY_PROVIDER[providerId] ?? "ext";
}

export function providerOf(prov: string): string {
  return PROVIDER_BY_PROV[prov] ?? prov;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function pinnedIds(): Set<string> {
  return new Set(readJson<string[]>("maam.desktop.pinnedIds", []));
}

export function savePinnedIds(ids: Set<string>): void {
  try {
    localStorage.setItem("maam.desktop.pinnedIds", JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export function unreadMap(): Record<string, number> {
  return readJson<Record<string, number>>("maam_unread_counts_v2", {});
}

export function lastTouchMap(): Record<string, number> {
  return readJson<Record<string, number>>("maam.chat.lastTouchMs", {});
}

export function fmtSessionTime(ts: number | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return "昨天";
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  if (now.getTime() - ts < 7 * 86400000) return week[d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtDateTime(ts: number | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

/** 调后端命令，返回新 snapshot（多数命令如此）；失败抛错由调用方 toast。 */
export async function cmd(
  name: string,
  args: Record<string, unknown> = {}
): Promise<ManagerSnapshot> {
  return invoke<ManagerSnapshot>(name, args);
}

export async function fetchSnapshot(): Promise<ManagerSnapshot> {
  return invoke<ManagerSnapshot>("get_manager_state");
}

export function onSnapshotChanged(
  cb: (snap: ManagerSnapshot) => void
): Promise<() => void> {
  // 上游 v0.9.16 群聊性能：后端推单条消息 patch，这里合并进最近 snapshot
  // 再回调，上层仍按全量 snapshot 处理。
  let last: ManagerSnapshot | null = null;
  const unlistens: Array<() => void> = [];
  const ready = Promise.all([
    listen<ManagerSnapshot>("manager-state-changed", (e) => {
      last = e.payload;
      cb(e.payload);
    }).then((u) => unlistens.push(u)),
    listen<{ groupId: string; message: ManagerSnapshot["groupChats"][number]["messages"][number] }>(
      "manager-group-message-patch",
      (e) => {
        if (!last) return;
        const group = (last.groupChats || []).find((g) => g.id === e.payload.groupId);
        if (!group) return;
        const idx = group.messages.findIndex((m) => m.id === e.payload.message.id);
        if (idx >= 0) group.messages[idx] = e.payload.message;
        else group.messages.push(e.payload.message);
        cb(last);
      }
    ).then((u) => unlistens.push(u)),
  ]);
  return ready.then(() => () => unlistens.forEach((u) => u()));
}

export interface DownloadEventPayload {
  id: number;
  filename: string;
  status: "started" | "progress" | "completed" | "failed";
  error?: string | null;
  receivedBytes?: number | null;
  totalBytes?: number | null;
}

/** 主窗再次点待办入口时后端 emit 到悬浮窗：重新定位当前会话本并聚焦。 */
export function onNotesFloatFocus(cb: () => void): Promise<() => void> {
  return listen<string>("notes-float-focus", () => cb());
}

export interface StackFloatEventPayload {
  kind: "downloads" | "drawer" | "command";
  target?: string | null;
  auto?: boolean;
}

/** 主窗再次打开已存在的下载/抽屉/命令悬浮窗：更新目标并聚焦内容。 */
export function onStackFloatFocus(
  cb: (ev: StackFloatEventPayload) => void
): Promise<() => void> {
  return listen<StackFloatEventPayload>("stack-float-focus", (e) => cb(e.payload));
}

/** 悬浮窗关闭通知主窗（下载手动关闭后本轮不再自动弹出）。 */
export function onStackFloatClosed(
  cb: (ev: StackFloatEventPayload) => void
): Promise<() => void> {
  return listen<StackFloatEventPayload>("stack-float-closed", (e) => cb(e.payload));
}

export function onStackFloatOpenFailed(
  cb: (message: string) => void
): Promise<() => void> {
  return listen<string>("stack-float-open-failed", (e) => cb(e.payload));
}

export function onDownloadEvent(
  cb: (ev: DownloadEventPayload) => void
): Promise<() => void> {
  return listen<DownloadEventPayload>("download-event", (e) => cb(e.payload));
}

/** 待办/笔记所属本子：当前账号绑定的本子，找不到退全局。 */
export function todoBookId(snap: ManagerSnapshot): string {
  const todo = snap.todo;
  if (!todo) return "global-todo";
  const active = snap.activeAccount
    ? `${snap.activeAccount.providerId}:${snap.activeAccount.uuid}`
    : null;
  const book =
    todo.books.find((b) => b.kind === "todo" && b.accountKey === active) ??
    todo.books.find((b) => b.kind === "todo" && b.isGlobal) ??
    todo.books.find((b) => b.kind === "todo");
  return book?.id ?? "global-todo";
}

export function noteBookId(snap: ManagerSnapshot): string {
  const todo = snap.todo;
  if (!todo) return "global-note";
  const active = snap.activeAccount
    ? `${snap.activeAccount.providerId}:${snap.activeAccount.uuid}`
    : null;
  const book =
    todo.books.find((b) => b.kind === "note" && b.accountKey === active) ??
    todo.books.find((b) => b.kind === "note" && b.isGlobal) ??
    todo.books.find((b) => b.kind === "note");
  return book?.id ?? "global-note";
}
