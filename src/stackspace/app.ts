// @ts-nocheck
/* Stack 空间版前端直搬 + 适配层（2026-12-28 同步空间左栏面板版）：结构/样式/交互与空间导出一致，
   数据与动作经 adapter.ts + 文末适配段接 Stack 真后端（snapshot/命令/
   现有弹窗桥接）。后端接口不动；对不上项见 stack-compare/空间对不上清单.md。
   原样为主的最小改动：#app/#window 改名防与旧壳重名、浮层挂 root、
   假动作入口拦截转真命令、假数据初始化时清空换 snapshot。
   下载/待办/笔记/详情/日志走左栏面板（占会话列表位、宽度各记），
   不再开真悬浮窗；左栏变宽经适配层同步真 WebView 几何。 */
import {
  bridge, cmd, fetchSnapshot, onSnapshotChanged, onDownloadEvent,
  provOf, providerOf, pinnedIds, savePinnedIds, unreadMap, lastTouchMap,
  fmtSessionTime, fmtDateTime, todoBookId, noteBookId, onNotesFloatFocus,
  onStackFloatFocus, onStackFloatClosed, onStackFloatOpenFailed,
} from './adapter';
import { invoke } from '@tauri-apps/api/core';

export function initStackSpace(){
/* 原生悬浮窗模式：?float=notes|downloads|drawer|command|logs 独立子窗口
   只渲染对应空间版面板，主窗会话不让位变窄；预览无原生窗以浮层模拟。 */
var FLOAT_KIND = new URLSearchParams(location.search).get('float');
if(['notes','downloads','drawer','command','logs'].indexOf(FLOAT_KIND)<0) FLOAT_KIND = null;
var FLOAT_MODE = !!FLOAT_KIND;
var FLOAT_TARGET = new URLSearchParams(location.search).get('target') || null;
var drawerTargetId = FLOAT_KIND==='drawer' ? FLOAT_TARGET : null;
var IS_TAURI = '__TAURI_INTERNALS__' in window;

var ICON = {
  search:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>',
  plus:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  gear:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.51 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>',
  sync:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
  sun:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>',
  auto:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg>',
  todo:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><polyline points="8 12.5 10.5 15 16 9"/></svg>',
  refresh:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
  dots:'<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5M9 3h6l1 7 3 3H5l3-3z"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 12.5 9.5 18 20 6"/></svg>',
  x:'<svg class="ic" style="width:14px;height:14px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>',
  chevR:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 5 16 12 9 19"/></svg>',
  back:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="14.5 5 7.5 12 14.5 19"/></svg>',
  clip:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.5l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 5a3.7 3.7 0 0 1 5.2 5.2l-8.2 8.2a1.85 1.85 0 0 1-2.6-2.6L14.5 8.7"/></svg>',
  img:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/></svg>',
  mic:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  send:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5.5 11.5 12 5 18.5 11.5"/></svg>',
  grid:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
  bolt:'<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z"/></svg>',
  users:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.3c2 .6 3.3 2.2 3.8 4.7"/></svg>',
  globe:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>',
  download:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M6.5 10.5L12 16l5.5-5.5M4 20h16"/></svg>',
  bell:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9zM10 20a2.2 2.2 0 0 0 4 0"/></svg>',
  heart:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5S3.5 15.5 3.5 9.3A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8.5 3.3c0 6.2-8.5 11.2-8.5 11.2z"/></svg>',
  shield:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.8-3 8.4-7 10-4-1.6-7-5.2-7-10V6z"/><polyline points="9 12 11.2 14.2 15 10"/></svg>',
  key:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8L20 3M16.5 6.5l3 3M13.8 9.2l2.4 2.4"/></svg>',
  edit:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4z"/></svg>',
  trash:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>',
  pause:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>',
  play:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  folder:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8A2 2 0 0 1 21 9.5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  chat:'<svg class="ic" style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/></svg>',
  copy:'<svg class="ic" style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  eye:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff:'<svg class="ic" style="width:15px;height:15px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5 12 5c1.7 0 3.2.5 4.5 1.2M21.5 12S18 19 12 19c-1.7 0-3.2-.5-4.5-1.2"/><path d="M4 4l16 16"/></svg>',
  undo:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 5.5L4 10l4.5 4.5"/><path d="M4 10h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 5.5L20 10l-4.5 4.5"/><path d="M20 10H10a6 6 0 0 0 0 12h3"/></svg>',
  note:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M14.5 3v4.5H19M9 12h6M9 16h6"/></svg>',
  palette:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-.6-1.6.4-2.4c.8-.7 2-.6 3-.6A4.6 4.6 0 0 0 22 11.4C21.6 6.7 17.3 3 12 3z"/><circle cx="7.5" cy="10.5" r="1.1" fill="currentColor"/><circle cx="12" cy="7.5" r="1.1" fill="currentColor"/><circle cx="16.5" cy="10.5" r="1.1" fill="currentColor"/></svg>',
  info:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.8" r="1.15" fill="currentColor" stroke="none"/></svg>',
  chevD:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 9.5 12 5 17 9.5"/><polyline points="7 14.5 12 19 17 14.5"/></svg>',
  plug:'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/></svg>',
  volLow:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19z" fill="currentColor" stroke="none"/><path d="M14.5 9.5a4 4 0 0 1 0 5"/></svg>',
  volHigh:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19z" fill="currentColor" stroke="none"/><path d="M14.5 9.5a4 4 0 0 1 0 5"/><path d="M17 7a7 7 0 0 1 0 10"/></svg>'
};

var PROVIDERS = [
  {id:'all',   label:'全部',   letter:'',  color:'#5c5c5c'},
  {id:'group', label:'群聊',   letter:'群', color:'#07c160'},
  {id:'Muse',  label:'Muse',   letter:'M',  color:'#016ae5', icon:'data:image/png;base64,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'},
  {id:'hark',  label:'Hark',   letter:'H',  color:'#111827', icon:'data:image/png;base64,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'},
  {id:'gpt',   label:'GPT',    letter:'G',  color:'#111111', icon:'data:image/png;base64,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'},
  {id:'gemini',label:'Gemini', letter:'✦',  color:'linear-gradient(135deg,#4285f4,#9b72cb)', icon:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAJAAAACQCAYAAADnRuK4AAAvJUlEQVR4nO29e5BkV33n+fmdc+/NyqxHv9UvSa03iFYjJAFCMMhIWGIIDGMMLB4PWDtjmNiIJWyIsE2A8XrGeANv2Bi8EYR3gQnPADYejAmBjNACM5IRIIFoSQghtdCz9Wi1pH5WVT7uveec3/5xzs3K6oe6AfWrqr4d2ZWZlZl17znf/P2+v8c5V3iBICJijLHeew8oQJ7nXHjhhZu2bNnyqquuuuqSM84449KNGzeu2Lhx4wV1XU+l18kLdQxHC1Vtjnne4yO99vled7R/84WCqjbHr4DkeT593333/azb7e59/PHH7/zOd75z1w9/+MPbH3zwwe0jbxNrrQ0heH2BDuiXnrxEHJOIQ5ZlvPzlL7/ijW98469fc801rz3//PM3t9vtKWstIQScc3jvsdZijEFEEBGMMcPPbJ6H5x/4o3nNz3EeL9hn/aI40t8OIQxfF0KY99N7T57nQBy/EAJ79+6dfvTRR396yy233HrTTTddv3Xr1tuccwAkIoUXiki/EKy1trm/du3atdddd917b7vttu/Pzs6q9177/b7OzMxot9v1g8HA1XXtE/uDLuGFRvDe+7qufb/fd9PT0356elq73a5WVaX79u3T733ve99/17ve9d7x8fG1h5rD4waJMACTk5PL/viP//g/PfzwwzurqtKyLLXb7YbBYFB775fIcmIRvPe+3+/Xs7Ozod/v6+zsrN599907P/KRj/ynycnJZYlERhoTfKwxyth3v/vdv/nDH/7wgRCC9no9HQwGrvGvSzixCCFo8lCjz/nBYOB6vZ7Wda0/+MEPHnjb2972m4ea22NFngxgw4YNG7761a/e6JzTqqp0MBjUumRpTiWEfr9fDwYDnZ6e1n/8x3+8ccOGDRtG5/gFhYiItdYAvOENb3jDgw8+uMM5p71eb8ninMIIIfher+eqqtJt27btuPbaa9+QSPTCubQmygL40Ic+9P5ut6tlWWpVVe5ED8ASXhhUVeV6vZ5OT0/rBz/4wfcDGGN+eRIly2MB/uiP/ujT3vt5VudAH7uEUxchBD87O+vKstQPf/jDn4aoiX5hEo26rS9+8YufTmF5pUtaZ0EiGYPQ6/Wqsiz1C1/4QkOiX8wSZVlmAT784Q83lqc+0Se5hGOLxqP0er26qir90Ic+9OlRLvw85MkA/vAP//D9I5ZnyWUtAoyQqKqqSn//93///aOcOCIazfP617/+ml6v11ieJeYsIjTurNvt1tPT03r11VdfM8qNUczzbU20tX79+tNuueWWu88444zTiqLQJuu8hMUBTYVaVQ2DwUCeeOKJZ6+66qqX7dy581mA0BTlgHnEEBEJIYRPfvKT/+3cc89da4wJB75mCQsfjWYWEZNlWTj77LPX/tVf/dV/CyGEwwrqxjy95S1veXu/39d+v1+PmLMlLEI0c9/v9+uZmRl985vf/PZRrkByYak4KuPj45M333zznRdffPHZ1tol17UEAFQ1VFUl99xzz6Ovf/3rL+12uzMNyQxE7RNCCL/7u7/7gcsuu+wc55xfIs8SGoiIUVV/ySWXnPO+973vAyGE0OhlaXxalmWrtm7dev+LXvSilXmeCyegU3AJJy9ERPv9vj7wwAN7Lr/88gvrut4NYKy1VlX1He94x29ccMEFqwE9br0hSziVIMYYveCCC1a/9a1v/Q1VVWOMNUlZm+uuu+49WZbp0eaLlrD4UBQFIqLve9/73lMUhQkhBBNCCJdeeunLX/WqV11WlqUaY6yewDbZJZyc0Jgbst57veiiiy7bsmXLy1U1GIC3vOUtb5uYmDDW2nCkD1rC4kae56HT6Zhf+7VfextABtgrr7zydXVdk8TzEji61RmLUSrmeS79fp8rr7zydYDNzj777A3nnHPOi51ztFotM5KlXkJDosMQZbG5elVtUj6cffbZLz7rrLM2mMsvv/y1q1atmgICS6H7HFTBmHgLi4soR4CISFixYsXUK1/5ytdmF1988Za0kG9plIjfIAXEWkJVAYoULYL3xOSYoMxf2brYkGWZhhC4+uqrt2Rbtmy5TFWX9A+gouAVyTIGP9pK+Pt/AGuw//adFJdeincVhmxop3VuefGigrVWVJX169dfZpYvX74yhDBvafGihReCMdS9Wdx/+VvavWna+/dQ/e3fE2ZmQQxojaoO9c9i1EFZluG958wzz1xpLrzwwvOrqsIYI4ttMBo0hEgiEXnwYdoz+zDrNyLFGMW+53CPb0dshlcdautREi2msRMR8d6zcePG8zPn3FSr1QKQxTYQB0IICJbq/vtoZTnqAvRLrAsMHvgZdvNmCIqaGG80O3acDBszHE+kpV6UZTlliLWvE31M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fxTuayGPqVFVQghHfuUChiCUvubC8Q2cblcwO5hhojNGsBYvSmEtVag5q1jGizqrKIPDLND+nqNBY4EAzOiDxQqReFXBSWnz0uWb2N+bpRgrKGyGFTBWqHzNluXrmZSCwMJpz/hF0VhVAyx6AkEsc7gQePmyTRQDSyVCp8jIMdRGmcDwsvH1uBAWJWEaNF8Y733qPwf13p/o4zrhEIQqeDa1VrExX0530GNsrIW1Qu0rzhxbxpmtZdSpbAGLy20diGSB4sq4xUqgeeI27h/DhLS4cGoDs/0utihQa6i05sLxtbRNNpTeh2uIX8iCeXRtmvceVZUsz/Np7/0UoCIii9mdicTrY2ye2MAN++8ltGsyC+3ScGHntLST/JFXUyxUEo1E6+qck6Iops2OHTseTEJaF7NJFoVghNoHLmivZYIxnpney4yvWZaNc97YaqqQko8sTvclqZ8qhKDGGJ566qkHzZNPPrnHWov3HmMWfHfH80I0XldjmRnnPRuv4Gw/xXm6jP+w7hVMmQ5KvOwAizjyMsbEzktreeKJJ/ZkTz311FZVvaauay2K4kQf4wlDsx2mEai947Xj53PpBWcRVBkno/Jx4wU4sgtbqGgskHNOAXbu3LnV/PjHP/4JQF3XYtLm34sN88o5aU+60nuKYBkLNpJHJC4RWmS650BYa3HOiapy8803/yS76667bu31etPGmCkRUWOMLJbBOByG+Y10ZR5zFMtyFgNSDkhDCGbPnj3TW7duvTXbtm3bjocffnjbJZdc8soQQzC72AkEiSjarC07eNubQxFpoY+btRZVDYB99NFHtz322GM7TF3X/uabb77FWktVVWqtPdHHedJhMVudBqpKlmXUda3WWr773e/eQtyaCb71rW/90+zsbKjr2iwR6MhYjIQSEfI8p65r0+v1wk033fRPEIup5r777vvRQw89tDWEIIBfjAN0KJxKexUea1hrkbiHn9x7771b77333h+JiDHGGFNVVfjGN77xWUDKsiTLsgXvz48Wi73q3qAoCqqqIoQgn/3sZz9bVVUwxhgTQvCAfO5zn/vKE088sauqKsmybFFnpWH+biWHuy0WGGPI81yrqpInnnhi17e+9a2vpLKXN6qq1lqze/fuXX/3d3/3KWOMKcvS53l+VIO4UG9HgxN9jMfr1mq1qKrKZ1lmPv/5z39qz549u4wxRlXjFa0kYcWKFZNf+9rX7jz33HPPnpqa0n6/v2iX/SxhLvIaHx8Pg8FA7r777kff9KY3Xdrtdmc0oVmVoSIiu3fv3v+Xf/mXHwSk1+uFVqu1qP3+Yocxhna7TVmWoaoq+fM///MPzszM7BcR0WRZhilW77231tobbrjhyzfddNM3vfdZCMEvhfWLF6k26oHsi1/84jdvvPHGL1trrR9pIJtnXpKoZtOmTafdcMMNd69evfq0ZcuWaVmWZjH3CS1GZFlGp9MJ/X5fHnnkkWevueaal+3Zs+fZpIuGZJjXvxFCCNZa2b59+84PfehD7zbGyOzsbGi1Wos+KlssUFWstXQ6He33+6EsS/nABz7w7l27du1MrmueJTmoASi5suzrX//6tz72sY99oK7rrNfrubGxseN3Fks4YbDWMj4+TlmWTlWzj33sYx+45ZZbvmWtzfwhep8P2UHmvXfWWvvXf/3Xn/z85z//GRHJu92ua7fbS6J6AaMhT1VVznuff/SjH/3MJz7xiU9mWWa99+5Q7zksGyTmqaXVaoW/+Zu/+fSb3vSm96pqPT4+ng0Gg0XdO73QICJDt1WWpXPO5Z/61Kc+85GPfOQ/WmuN916BQ+ZzntecJJ9nWq2W/9M//dNP/9Zv/dZ7W62Wn5iYkKqqjHOHJOUSTgGIzF1/rdVqMTY2Fnq9nqqq/ehHP/qZj3/84/8xRVyBw5AHjmJfCYk+S1Q1/N7v/d77P/jBD35CRBgfH/ciYquqWlRp/YUEay1J2/qqqmy/3+cv/uIvPvDxj3/8k9ZaE0JQPcLkHpWgadyZ9z68+c1vfsOf/dmf/e26devWW2t9u90W55xxzi0R6RSBMYZWq0We56EsS1VV+/DDDz/9B3/wB//+29/+9v93JLc1ip9LEScl7s4555wNf/Inf/LZa6+99o0ArVbLtVot65yTJSKdXFCd66a01lIUBXmea13X3nuflWXJl770pW989KMffc/OnTt3NHN8tJ//c4dUo5nId7zjHb/5/ve//z+fd955F4QQKIrCt1otAYz3Hu/90rr744jmizu6asRaS5ZlZFmGiATnnDrnrIhw1113/ewTn/jEn1x//fX/APPn9mjxC8XkqfFeVDWsWbNm2W//9m9/4J3vfOf/dsYZZ6xNB65FUfg8z03z2hDCcFOihlQHWqrRAThZrdgLlcYYPb/RzzzwvA8ci0Ptfj/ar2StxVqLMYZUMNe6rkNd11ZEpK5rHnrooWeuv/76/+dTn/rUJ2ZnZ/cfrd45FH6p0Rhl7Jo1a9Zed911b7n22mv//bnnnnvFxMQEjTvLsizkea5Zlkk6OWk6AeDQ2wyfygR6oUh2qPVno41tBxBIQwgaQsA5p3VdSwjBGBO3Ju71etx33323feYzn/nbG2644WvdbvcZ+MWszrxj/MVPb3hCYowxzUHkec7FF198xdVXX/3rv/Irv/Lac845Z3On05lqvkmNFTrgmzJctAbMWyF7qG/cicTRrM443HEeLfkO9eUZ7VNqxnH05pwjz/PhZ3jv2bdv3/Rjjz3201tvvfXWb3/729ffeeedtzWpF2utDcnsHPGgnu94f5k3z/ugSKSGzQpRtG3evHnTZZdd9qrNmzdfsmnTpkvXrl27Yv369RfUdT2VugJOPCueB0ci8NEQ6ki/O9J7DuXWRqCA5Hk+vW3btp/Nzs7uveeee+7ctm3bXXfcccftDz/88PbRtybi+F+WOA3+f5QUIA/mKQcwAAAAAElFTkSuQmCC'},
  {id:'ds',    label:'DeepSeek',letter:'D', color:'#4d6bfe', icon:'data:image/png;base64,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'},
  {id:'doubao',label:'豆包',   letter:'豆', color:'#3370ff', icon:'data:image/png;base64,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'},
  {id:'ext',   label:'API/CLI',letter:'{ }',color:'#6366f1'}
];
function prov(id){ for(var i=0;i<PROVIDERS.length;i++) if(PROVIDERS[i].id===id) return PROVIDERS[i]; return PROVIDERS[0]; }
function provIcon(p){ return p.icon ? '<img class="prov-ic" src="'+p.icon+'" alt="" draggable="false">' : esc(p.letter); }
function provTileCls(p){ return p.iconPad ? ' tile-pad' : ''; }

var NODES = [
  {id:'n1', name:'香港 01 · 优化线路', region:'HK', proto:'SOCKS5', host:'hk1.proxy.example.net', port:1080, latency:38,  state:'online',  color:'#07c160', tz:'Asia/Hong_Kong', bypassTun:true},
  {id:'n2', name:'香港 02 · 备用',     region:'HK', proto:'SOCKS5', host:'hk2.proxy.example.net', port:1080, latency:64,  state:'online',  color:'#059669', tz:'Asia/Hong_Kong', bypassTun:false},
  {id:'n3', name:'东京 01',            region:'JP', proto:'HTTP',   host:'jp1.proxy.example.net', port:8080, latency:92,  state:'online',  color:'#4285f4', tz:'Asia/Tokyo', bypassTun:true},
  {id:'n4', name:'新加坡 01 · IEPL',   region:'SG', proto:'VLESS',  host:'sg1.sub.example.net',   port:443,  latency:118, state:'online',  color:'#af52de', source:'s1', tz:'Asia/Singapore', bypassTun:true,
   link:'vless://3f8a1c2e-0000-4000-8000-000000000004@sg1.sub.example.net:443?security=tls#%E6%96%B0%E5%8A%A0%E5%9D%A1%2001%20%C2%B7%20IEPL'},
  {id:'n5', name:'美西 · 洛杉矶',       region:'US', proto:'SOCKS5', host:'us1.proxy.example.net', port:1080, latency:168, state:'slow',    color:'#f59e0b', tz:'America/Los_Angeles', bypassTun:false},
  {id:'n6', name:'法兰克福 01',         region:'DE', proto:'Trojan', host:'de1.sub.example.net',   port:8443, latency:214, state:'slow',    color:'#6366f1', source:'s1', tz:'Europe/Berlin', bypassTun:false,
   link:'trojan://demo-pass@de1.sub.example.net:8443#%E6%B3%95%E5%85%B0%E5%85%8B%E7%A6%8F%2001'},
  {id:'n8', name:'台北 01 · 备用',      region:'TW', proto:'SS',     host:'tw1.sub.example.net',   port:8388, latency:56,  state:'online',  color:'#0ea5e9', source:'s1', enabled:false, tz:'Asia/Taipei', bypassTun:true,
   link:'ss://YWVzLTI1Ni1nY206ZGVtby1wYXNz@tw1.sub.example.net:8388#%E5%8F%B0%E5%8C%97%2001%20%C2%B7%20%E5%A4%87%E7%94%A8'},
  {id:'n7', name:'自建 · 家里宽带',      region:'家', proto:'SOCKS5', host:'home.example.net',      port:7890, latency:null,state:'offline', color:'#94a3b8', tz:'Asia/Shanghai', bypassTun:true}
];
function node(id){ for(var i=0;i<NODES.length;i++) if(NODES[i].id===id) return NODES[i]; return null; }
function isLocalHost(host){ return /^(127\.0\.0\.1|localhost|::1)$/i.test(String(host||'').trim()); }
function isLocalNode(n){ return !!n && isLocalHost(n.host); }
/* proxy category of a node, for the account picker:
   'local' 本地端口 / 'airport' 机场 (subscription and manually added
   nodes alike; 直连 is not a node) */
function proxyCatOf(n){
  return isLocalNode(n) ? 'local' : 'airport';
}
/* 本地端口节点的出口（节点）IP：真机经本地代理请求 IP 回显解析
   （后端 test_proxy_pool 对本地节点并发 probe_proxy_exit_ip，
   ipinfo.io 经代理返回 ip+country·city），测速时重新解析。
   按 协议|host:port 缓存本会话已解析结果，snapshot 重建节点时回填；
   未解析过显示待解析，绝不填演示 IP。 */
var exitCache = {};
function exitKeyOf(proto, host, port){
  return String(proto||'').toLowerCase()+'|'+String(host||'').toLowerCase()+':'+port;
}
function cacheExit(proto, host, port, ip, region){
  if(!ip) return;
  exitCache[exitKeyOf(proto, host, port)] = {ip:ip, region:region||''};
}
function cachedExit(proto, host, port){
  return exitCache[exitKeyOf(proto, host, port)] || null;
}
/* '节点 IP 1.2.3.4（HK · Hong Kong）', or the pending state before a probe */
function nodeIpText(n){
  if(n && n.exitIp) return '节点 IP '+n.exitIp+(n.exitRegion?'（'+n.exitRegion+'）':'');
  return '节点 IP 待解析，测速后显示';
}
/* 本地端口可直连解析的链接（http/https/socks5）；其它协议的本地
   节点（如本地 vless 入站）后端无法直连解析，返回 '' 保持待解析 */
function localProxyLink(proto, host, port, user, pass){
  var pr = String(proto||'').toLowerCase();
  if(pr==='socks') pr = 'socks5';
  if(['http','https','socks5'].indexOf(pr)<0) return '';
  var auth = user ? encodeURIComponent(user)+(pass?':'+encodeURIComponent(pass):'')+'@' : '';
  var h = String(host||'').indexOf(':')>=0 && String(host).charAt(0)!=='['
    ? '['+host+']' : host;
  return pr+'://'+auth+h+':'+port;
}
/* 经本地代理真实解析一个本地端口的出口 IP（添加节点/导入预览/
   全池测速后补解析共用）：走现有 test_proxy_pool 传单条本地链接，
   后端对本地节点并发解析并回 exitIp/exitLocation。失败返回 null，
   界面保持待解析，不编 IP。 */
function resolveLocalExitReal(link, proto, host, port){
  /* 后端 parse_account_proxy 拒绝带 #名称 的链接，剥掉 fragment */
  link = String(link||'').split('#')[0];
  if(!IS_TAURI || !link) return Promise.resolve(null);
  var providerId = ((SNAP && SNAP.accounts||[]).filter(function(a){
    return a.providerId!=='xiaodou'; })[0] || {}).providerId || 'Muse';
  return invoke('test_proxy_pool', {
    providerId:providerId, rawProxies:[link], subscriptionNodes:null,
    bypassTun:true, enableIpv6:null
  }).then(function(res){
    var r = (res||[])[0];
    if(r && r.exitIp){
      cacheExit(proto, host, port, r.exitIp, r.exitLocation||'');
      return {ip:r.exitIp, region:r.exitLocation||''};
    }
    return null;
  }).catch(function(){ return null; });
}
/* 节点弹窗状态行更新：只改 DOM 文本不整页 render，异步解析回来时
   不抢正在输入的焦点（焦点修复不回归） */
function setModalLinkStatus(m, cls, text){
  m.linkStatus = {cls:cls, text:text};
  var el = spaceQuery('#modal-scrim .front-status');
  if(el && state.modal===m){ el.className = 'front-status '+cls; el.textContent = text; }
}
/* 添加节点填本地端口：先显示解析中，经本地代理真实解析后把节点 IP
   写回状态行；解析不到显示待解析。seq 防旧端口结果覆盖新输入。 */
function resolveLocalIntoStatus(m, proto, host, port, link, prefix, suffix){
  var seq = (m.__exitSeq = (m.__exitSeq||0)+1);
  var cached = cachedExit(proto, host, port);
  if(cached){
    setModalLinkStatus(m, 'ok', prefix+' · 节点 IP '+cached.ip+
      (cached.region?'（'+cached.region+'）':'')+suffix);
    return;
  }
  setModalLinkStatus(m, '', prefix+' · 节点 IP 解析中…');
  resolveLocalExitReal(link, proto, host, port).then(function(ex){
    if(state.modal!==m || m.__exitSeq!==seq) return;
    if(ex) setModalLinkStatus(m, 'ok', prefix+' · 节点 IP '+ex.ip+
      (ex.region?'（'+ex.region+'）':'')+suffix);
    else setModalLinkStatus(m, 'ok', prefix+' · 节点 IP 待解析，保存测速后显示'+suffix);
  });
}
/* 导入预览里的本地端口行：逐行真实解析出口 IP（同端口去重），
   解析中/待解析状态与代理池行一致；只更新行 DOM 不整页 render */
function resolvePreviewLocalExits(m){
  if(!m || !m.preview) return;
  var jobs = {};
  m.preview.forEach(function(x, i){
    if(!isLocalHost(x.host)) return;
    var cached = cachedExit(x.proto, x.host, x.port);
    if(cached){ x.exitIp = cached.ip; x.exitRegion = cached.region; x.exitState = 'done'; return; }
    x.exitState = 'resolving';
    var key = exitKeyOf(x.proto, x.host, x.port);
    if(!jobs[key]){
      var link = localProxyLink(x.proto, x.host, x.port, x.user, x.pass);
      jobs[key] = link ? resolveLocalExitReal(link, x.proto, x.host, x.port)
                       : Promise.resolve(null);
    }
    jobs[key].then(function(ex){
      if(ex){ x.exitIp = ex.ip; x.exitRegion = ex.region; x.exitState = 'done'; }
      else x.exitState = 'pending';
      if(state.modal!==m) return;
      var hostEl = spaceQuery('[data-imp-row="'+i+'"] .imp-host');
      if(hostEl) hostEl.innerHTML = esc(x.host)+':'+x.port+' · '+
        (x.exitIp ? '节点 IP '+esc(x.exitIp)+(x.exitRegion?'（'+esc(x.exitRegion)+'）':'')
                  : '节点 IP 待解析，导入测速后显示');
    });
  });
}
/* account proxy binding: 'direct', a node id, or 'auto:<poolId>' —
   auto-bound accounts follow the fastest enabled node in that pool
   after each speed test; a manually picked node never moves. */
function isAutoProxy(v){ return typeof v==='string' && v.indexOf('auto:')===0; }
function autoPoolId(v){ return isAutoProxy(v) ? v.slice(5) : ''; }
function poolName(pid){
  if(pid==='manual') return MANUAL_POOL.name;
  var sb = sub(pid); if(sb) return sb.name;
  var rp = (typeof realPools==='function' ? realPools() : [])
    .filter(function(p){ return p.id===pid; })[0];
  return rp ? rp.name : '代理池';
}
function poolList(){
  return [{id:'manual', name:MANUAL_POOL.name}].concat(
    SUBS.map(function(sb){ return {id:sb.id, name:sb.name}; }));
}
function bestNodeInPool(pid){
  var best = null;
  NODES.forEach(function(n){
    if(poolIdOf(n)===pid && nodeEnabled(n) && n.latency!=null &&
       (!best || n.latency<best.latency)) best = n;
  });
  return best;
}
function resolveProxyNode(v){
  if(!v || v==='direct') return null;
  if(isAutoProxy(v)) return bestNodeInPool(autoPoolId(v));
  return node(v);
}
/* category-first label, same 直连 / 本地端口 / 机场 split as the picker */
function proxyLabel(pid){
  if(!pid||pid==='direct') return '直连';
  if(isAutoProxy(pid)){
    var best = bestNodeInPool(autoPoolId(pid));
    var head = '机场 · '+poolName(autoPoolId(pid));
    return head+' · 自动最优'+
      (best ? '（当前 '+best.name+
        (isLocalNode(best) ? ' · '+nodeIpText(best) : '')+
        ' · '+best.latency+' ms）' : '（暂无可用节点）');
  }
  if(pid.indexOf('url:')===0){
    var fp = parseNodeLink(pid.slice(4));
    if(fp && isLocalHost(fp.host)){
      var ex = cachedExit(fp.proto, fp.host, fp.port);
      return '本地端口 · '+fp.host+':'+fp.port+' · '+
        nodeIpText(ex ? {exitIp:ex.ip, exitRegion:ex.region} : null);
    }
    return fp ? '机场 · '+fp.host+':'+fp.port : '机场 · 独立代理';
  }
  var n=node(pid); if(!n) return '直连';
  var tail = nodeEnabled(n)?'':'（已停用）';
  if(isLocalNode(n)) return '本地端口 · '+n.host+':'+n.port+' · '+nodeIpText(n)+tail;
  if(isSubNode(n)) return '机场 · '+poolName(poolIdOf(n))+' · '+n.name+tail;
  if(n.poolId && MANUAL_POOL.realPoolId && n.poolId!==MANUAL_POOL.realPoolId)
    return '机场 · '+poolName(n.poolId)+' · '+n.name+tail;
  return '机场 · '+n.name+tail;
}
function boundCount(nid){
  return ACCOUNTS.filter(function(a){
    var r = resolveProxyNode(a.proxy);
    return r && r.id===nid;
  }).length;
}
/* ---------------- proxy subscriptions & link parsing ---------------- */
var SUBS = [
  {id:'s1', name:'示例机场', url:'https://sub.example.net/api/v1/client/subscribe?token=demo-token',
   updated:'今天 09:12', variant:0, autoSelect:false}
];
function sub(id){ for(var i=0;i<SUBS.length;i++) if(SUBS[i].id===id) return SUBS[i]; return null; }
/* proxy pools: the manual pool plus one pool per subscription.
   Accounts bind a node in a pool; there is no global current node.
   Auto-select is a per-pool switch. */
var MANUAL_POOL = {id:'manual', name:'手动节点池', autoSelect:true};
function isSubNode(n){ return !!(n && n.source && n.source!=='manual'); }
function poolIdOf(n){ return isSubNode(n) ? n.source : 'manual'; }
function poolAutoSelect(pid){
  if(pid==='manual') return !!MANUAL_POOL.autoSelect;
  var sb = sub(pid); return !!(sb && sb.autoSelect);
}
function setPoolAutoSelect(pid, on){
  if(pid==='manual'){ MANUAL_POOL.autoSelect = on; return; }
  var sb = sub(pid); if(sb) sb.autoSelect = on;
}
var REGION_TZ = {HK:'Asia/Hong_Kong',TW:'Asia/Taipei',JP:'Asia/Tokyo',SG:'Asia/Singapore',
  KR:'Asia/Seoul',US:'America/Los_Angeles',DE:'Europe/Berlin',UK:'Europe/London',
  FR:'Europe/Paris',NL:'Europe/Amsterdam',AU:'Australia/Sydney',CA:'America/Toronto',
  IN:'Asia/Kolkata','家':'Asia/Shanghai','本地':'Asia/Shanghai'};
function nodeEnabled(n){ return !!n && n.enabled!==false; }
function subNodes(sid){ return NODES.filter(function(n){ return n.source===sid; }); }
var PROTO_LABEL = {vless:'VLESS', vmess:'VMess', ss:'SS', ssr:'SSR', trojan:'Trojan',
  hysteria2:'Hysteria2', hy2:'Hysteria2', tuic:'TUIC', socks5:'SOCKS5', socks:'SOCKS5',
  http:'HTTP', https:'HTTPS'};
var REGION_KEYS = [
  ['HK','香港|Hong ?Kong|\\bHK\\b'],['TW','台北|台湾|Taiwan|\\bTW\\b'],
  ['JP','东京|大阪|日本|Tokyo|Osaka|Japan|\\bJP\\b'],['SG','新加坡|Singapore|\\bSG\\b'],
  ['KR','首尔|韩国|Seoul|Korea|\\bKR\\b'],['US','洛杉矶|圣何塞|西雅图|美国|美西|美东|Los Angeles|San Jose|\\bUS\\b'],
  ['DE','法兰克福|德国|Frankfurt|Germany|\\bDE\\b'],['UK','伦敦|英国|London|\\bUK\\b'],
  ['FR','巴黎|法国|Paris|France|\\bFR\\b'],['NL','阿姆斯特丹|荷兰|Amsterdam|\\bNL\\b'],
  ['AU','悉尼|澳大利亚|Sydney|\\bAU\\b'],['CA','多伦多|温哥华|加拿大|Toronto|Vancouver|\\bCA\\b'],
  ['IN','孟买|印度|Mumbai|\\bIN\\b'],['本地','本地端口|127\\.0\\.0\\.1|localhost'],['家','家里|自建|宽带']
];
var REGION_COLOR = {HK:'#07c160',TW:'#0ea5e9',JP:'#4285f4',SG:'#af52de',KR:'#f43f5e',
  US:'#f59e0b',DE:'#6366f1',UK:'#334155',FR:'#2563eb',NL:'#ea580c',AU:'#059669',
  CA:'#dc2626',IN:'#d97706','家':'#94a3b8','本地':'#0891b2'};
function guessRegion(name){
  for(var i=0;i<REGION_KEYS.length;i++)
    if(new RegExp(REGION_KEYS[i][1],'i').test(name||'')) return REGION_KEYS[i][0];
  return '';
}
function regionColor(region, name){
  if(REGION_COLOR[region]) return REGION_COLOR[region];
  var palette = ['#07c160','#4285f4','#7c5cff','#f59e0b','#6366f1','#0ea5e9','#f43f5e'];
  var h = 0, s = String(name||'');
  for(var i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}
function b64decode(s){
  s = String(s||'').replace(/\s+/g,'').replace(/-/g,'+').replace(/_/g,'/');
  while(s.length % 4) s += '=';
  try{
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for(var i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }catch(e){ return ''; }
}
function safeDecode(s){ try{ return decodeURIComponent(s); }catch(e){ return s; } }
/* one node link -> {name,proto,host,port,user,pass,link} or null */
function parseNodeLink(raw){
  var link = String(raw||'').trim();
  /* bare host:port (e.g. a local Clash port 127.0.0.1:7890) = SOCKS5 */
  var bare = link.match(/^(?:([^@/:]+)(?::([^@/]*))?@)?(\[[^\]]+\]|[\w.-]+):(\d{1,5})$/);
  if(bare && link.indexOf('://')<0){
    var bHost = bare[3].replace(/^\[|\]$/g,''), bPort = parseInt(bare[4],10);
    if(bPort>=1 && bPort<=65535){
      var bName = isLocalHost(bHost) ? '本地端口 · '+bHost+':'+bPort
        : 'SOCKS5 · '+bHost+':'+bPort;
      return {name:bName, proto:'SOCKS5', host:bHost, port:bPort,
        user:safeDecode(bare[1]||''), pass:safeDecode(bare[2]||''),
        link:'socks5://'+(bare[1]?bare[1]+(bare[2]?':'+bare[2]:'')+'@':'')+
          (bHost.indexOf(':')>=0?'['+bHost+']':bHost)+':'+bPort};
    }
    return null;
  }
  var m = link.match(/^([a-z][a-z0-9]*):\/\/(.+)$/i);
  if(!m) return null;
  var scheme = m[1].toLowerCase(), proto = PROTO_LABEL[scheme];
  if(!proto) return null;
  var rest = m[2], name = '';
  var hash = rest.indexOf('#');
  if(hash >= 0){ name = safeDecode(rest.slice(hash+1)).trim(); rest = rest.slice(0,hash); }
  var host = '', port = 0, user = '', pass = '';
  if(scheme === 'vmess'){
    var json = b64decode(rest.split('?')[0]);
    try{
      var v = JSON.parse(json);
      host = v.add||''; port = parseInt(v.port,10)||0;
      if(!name) name = v.ps||'';
      user = v.id||'';
    }catch(e){ return null; }
  } else if(scheme === 'ss' || scheme === 'ssr'){
    var body = rest.split('?')[0].replace(/\/$/,'');
    var at = body.lastIndexOf('@');
    if(at >= 0){
      var ui = body.slice(0,at), hp = body.slice(at+1);
      var dec = ui.indexOf(':') < 0 ? b64decode(ui) : safeDecode(ui);
      var ci = dec.indexOf(':');
      if(ci >= 0){ user = dec.slice(0,ci); pass = dec.slice(ci+1); }
      var hpm = hp.match(/^\[?([^\]]+)\]?:(\d+)$/);
      if(hpm){ host = hpm[1]; port = parseInt(hpm[2],10); }
    } else {
      var whole = b64decode(body);
      var wm = whole.match(/^([^:]+):([^@]*)@(.+):(\d+)$/);
      if(wm){ user = wm[1]; pass = wm[2]; host = wm[3]; port = parseInt(wm[4],10); }
    }
  } else {
    try{
      var u = new URL(link);
      host = u.hostname; port = parseInt(u.port,10)||0;
      user = safeDecode(u.username||''); pass = safeDecode(u.password||'');
    }catch(e){
      var mm = rest.match(/^(?:([^@/]+)@)?([^/:?]+):(\d+)/);
      if(mm){ host = mm[2]; port = parseInt(mm[3],10);
        var cred = safeDecode(mm[1]||''), c2 = cred.indexOf(':');
        if(c2 >= 0){ user = cred.slice(0,c2); pass = cred.slice(c2+1); } else user = cred;
      }
    }
  }
  if(!host || !port || port < 1 || port > 65535) return null;
  if(!name) name = proto + ' · ' + host;
  return {name:name, proto:proto, host:host, port:port, user:user, pass:pass, link:link};
}
function parseNodeLinks(text){
  var nodes = [], bad = 0;
  String(text||'').split(/\r?\n/).forEach(function(line){
    line = line.trim();
    if(!line) return;
    var n = parseNodeLink(line);
    if(n){ nodes.push(n); return; }
    /* 后端支持的模板/端口段写法前端解析不了但可原样导入：
       http://{account}:TOKEN@127.0.0.1:2260、http://127.0.0.1:17891-17895 */
    if(/^[a-z][a-z0-9]*:\/\//i.test(line) &&
       (line.indexOf('{')>=0 || /:\d+-\d+(#|$)/.test(line))){
      nodes.push({name:'模板/端口段节点', proto:'HTTP', host:'', port:0,
        user:'', pass:'', link:line});
      return;
    }
    bad++;
  });
  return {nodes:nodes, bad:bad};
}
/* Clash YAML: pull name/type/server/port out of each proxy entry */
function parseClash(text){
  var nodes = [], bad = 0;
  var start = text.indexOf('proxies:');
  var body = start >= 0 ? text.slice(start + 8) : text;
  var chunks = body.split(/\n\s*-\s+/);
  chunks.forEach(function(chunk){
    if(chunk.indexOf('server') < 0) return;
    function grab(key){
      var mm = chunk.match(new RegExp(key + '\\s*:\\s*"?([^",}\\n]+)"?'));
      return mm ? mm[1].trim() : '';
    }
    var host = grab('server'), port = parseInt(grab('port'),10)||0;
    var type = (grab('type')||'').toLowerCase();
    var proto = PROTO_LABEL[type] || (type ? type.toUpperCase() : 'VLESS');
    var name = grab('name') || (proto + ' · ' + host);
    if(host && port)
      nodes.push({name:name, proto:proto, host:host, port:port, user:'', pass:'',
        link:type + '://' + host + ':' + port + '#' + encodeURIComponent(name)});
    else bad++;
  });
  return {nodes:nodes, bad:bad};
}
/* demo subscription fetch: deterministic fake nodes derived from the URL.
   variant>0 simulates the airport having rotated its node list. */
function demoSubNodes(url, variant){
  var h = 2166136261;
  for(var i=0;i<url.length;i++){ h ^= url.charCodeAt(i); h = Math.imul(h, 16777619); }
  function rnd(){ h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }
  var domain = 'example.net';
  try{
    var parts = new URL(url).hostname.split('.');
    domain = parts.length > 2 ? parts.slice(1).join('.') : parts.join('.');
  }catch(e){}
  var cities = [
    ['香港','HK'],['台北','TW'],['东京','JP'],['大阪','JP'],['新加坡','SG'],
    ['首尔','KR'],['洛杉矶','US'],['圣何塞','US'],['法兰克福','DE'],['伦敦','UK'],
    ['悉尼','AU'],['多伦多','CA']
  ];
  var suffix = ['IEPL','优化线路','直连','中转','BGP','专线'];
  var protos = [['VLESS','vless'],['SS','ss'],['Trojan','trojan'],['Hysteria2','hysteria2'],['VMess','vmess']];
  var ports = [443,8443,2053,2083,8388,1080];
  var count = 8 + Math.floor(rnd()*4), out = [], used = {};
  for(var k=0;k<count;k++){
    var ci = Math.floor(rnd()*cities.length);
    if(variant && k === count-1) ci = (ci + variant*3) % cities.length;
    var city = cities[ci], num = 1 + Math.floor(rnd()*4);
    var name = city[0] + ' 0' + num + ' · ' + suffix[Math.floor(rnd()*suffix.length)];
    if(used[name]) name = city[0] + ' 0' + (num+4) + ' · ' + suffix[Math.floor(rnd()*suffix.length)];
    used[name] = 1;
    var pr = protos[Math.floor(rnd()*protos.length)];
    var host = city[1].toLowerCase() + num + '.' + domain;
    var port = ports[Math.floor(rnd()*ports.length)];
    out.push({name:name, proto:pr[0], host:host, port:port, user:'', pass:'',
      link:pr[1] + '://demo-' + city[1].toLowerCase() + num + '@' + host + ':' + port +
        '#' + encodeURIComponent(name)});
  }
  return out;
}
/* whatever was pasted into the subscription box -> parsed preview */
function parseSubscriptionInput(text){
  var t = String(text||'').trim();
  if(!t) return {kind:'empty', nodes:[], bad:0};
  if(/^https?:\/\/\S+$/.test(t))
    return {kind:'url', url:t, nodes:[], bad:0}; /* 真拉取走 fetch_subscription_nodes */
  if(t.indexOf('proxies:') >= 0){
    var c = parseClash(t);
    return {kind:'clash', nodes:c.nodes, bad:c.bad};
  }
  if(t.indexOf('://') >= 0){
    var l = parseNodeLinks(t);
    return {kind:'links', nodes:l.nodes, bad:l.bad};
  }
  /* bare host:port lines, e.g. a local port 127.0.0.1:7890 */
  if(/(^|\n)\s*(?:[^@\s/:]+(?::[^@\s/]*)?@)?[\w.-]+:\d{1,5}\s*($|\n)/.test(t)){
    var bl = parseNodeLinks(t);
    if(bl.nodes.length) return {kind:'links', nodes:bl.nodes, bad:bl.bad};
  }
  var dec = b64decode(t);
  if(dec.indexOf('://') >= 0){
    var b = parseNodeLinks(dec);
    return {kind:'base64', nodes:b.nodes, bad:b.bad};
  }
  return {kind:'unknown', nodes:[], bad:1};
}
function nodeKey(n){ return n.proto + '|' + n.host + ':' + n.port; }
function makeNode(p, source){
  var region = isLocalHost(p.host) ? '本地' : guessRegion(p.name);
  return {id:uid('n'), name:p.name, region:region || p.proto.slice(0,2),
    proto:p.proto, host:p.host, port:p.port, latency:null, state:'online',
    color:regionColor(region, p.name), source:source, enabled:true,
    tz:REGION_TZ[region]||'Asia/Shanghai', bypassTun:false,
    user:p.user||'', pass:p.pass||'', link:p.link||''};
}
/* after nodes vanish, accounts bound to them fall back to direct */
function fixNodeRefs(removedIds){
  ACCOUNTS.forEach(function(a){
    if(removedIds.indexOf(a.proxy) >= 0) a.proxy = 'direct';
  });
}
function removeNodes(ids){
  for(var i=NODES.length-1;i>=0;i--)
    if(ids.indexOf(NODES[i].id) >= 0) NODES.splice(i,1);
  fixNodeRefs(ids);
}


var ACCOUNTS = [
  {id:'g1', prov:'group', name:'多 AI 协同群', tag:'群(3)', tagCls:'group', color:'linear-gradient(135deg,#07c160,#059669)',
   letter:'群', state:'online', unread:2, pinned:true, time:'21:48', email:'', proxy:'direct',
   members:['a1','a2','a3'],
   kb:[{id:'kb1', name:'界面方向备忘.md', size:'12 KB', time:'今天 21:52', on:true},
       {id:'kb2', name:'代理分配表.pdf', size:'240 KB', time:'昨天 23:10', on:true}],
   files:[{id:'gf1', name:'需求文档.pdf', size:'1.1 MB', time:'今天 20:40', from:'Muse 主号'},
          {id:'gf2', name:'模型对比表.xlsx', size:'312 KB', time:'昨天 22:03', from:'GPT Plus'}],
   preview:'Muse: 方案已整理成三点，先看第二点', quota:null},
  {id:'a1', prov:'Muse', name:'Muse 主号', tag:'Muse · 网页', tagCls:'web', color:'#d97757', letter:'主',
   state:'online', unread:0, pinned:true, time:'21:52', email:'user@example.com', proxy:'n1', tz:'Asia/Shanghai', lightweight:true,
   preview:'左侧点「在线」，能看到占内存的会话', quota:{pct:72, text:'额度剩余 72% · 4 小时后重置'}},
  {id:'a2', prov:'gpt', name:'GPT Plus', tag:'ChatGPT · 网页', tagCls:'web', color:'#10a37f', letter:'P',
   state:'limited', unread:0, pinned:false, time:'20:17', email:'user@example.com', proxy:'n3', tz:'America/Los_Angeles',
   preview:'已限额 · 约 2 小时后重置', quota:{pct:6, text:'额度剩余 6% · 2 小时后重置'}},
  {id:'a3', prov:'gemini', name:'Gemini Pro', tag:'Gemini · 网页', tagCls:'web', color:'linear-gradient(135deg,#4285f4,#9b72cb)', letter:'G',
   state:'online', unread:0, pinned:false, time:'19:03', email:'user2@example.com', proxy:'n4', tz:'Asia/Singapore',
   preview:'提取好了，一共 14 行，需要我整理成表格吗？', quota:{pct:41, text:'额度剩余 41% · 明日重置'}},
  {id:'a4', prov:'Muse', name:'Muse 备用', tag:'Muse · 网页', tagCls:'warn', color:'#c08552', letter:'备',
   state:'offline', unread:0, pinned:false, time:'昨天', email:'backup@example.com', proxy:'n2', tz:'Asia/Hong_Kong',
   preview:'登录态失效，请重登', quota:null},
  {id:'a5', prov:'ds', name:'DeepSeek 日常', tag:'DeepSeek · 网页', tagCls:'web', color:'#4d6bfe', letter:'深',
   state:'online', unread:0, pinned:false, time:'昨天', email:'138****0000', proxy:'direct', tz:'Asia/Shanghai',
   preview:'这段代码的时间复杂度是 O(n log n)', quota:null},
  {id:'a6', prov:'doubao', name:'豆包 写作', tag:'豆包 · 网页', tagCls:'web', color:'linear-gradient(135deg,#2f7bff,#00a6ff)', letter:'豆',
   state:'online', unread:1, pinned:false, time:'周一', email:'138****0000', proxy:'direct', tz:'Asia/Shanghai',
   preview:'标题给你三个版本，第二个更抓人', quota:null},
  {id:'a7', prov:'ext', name:'本地 CLI', tag:'CLI', tagCls:'ext', color:'linear-gradient(135deg,#6366f1,#4f46e5)', letter:'C',
   state:'online', unread:0, pinned:false, time:'周一', email:'claude --model sonnet', proxy:'direct', tz:'Asia/Shanghai',
   preview:'claude --model sonnet', quota:null}
];

var CHATS = {
  g1:[['ai','Muse','三家方案我都看完了，核心分歧在侧栏宽度。'],
      ['ai','GPT','同意。268px 在小屏上太占地方，建议可拖拽。'],
      ['me','','那就先按可拖拽做，默认 268。'],
      ['ai','Muse','方案已整理成三点，先看第二点：在线状态只留一个圆点，别再加文字了。']],
  a1:[['me','','左侧栏还是图标形式吧，按平台选全部 / Muse / GPT 那种。'],
      ['ai','','好，左侧是平台图标列，点哪个平台，列表就只显示哪个平台。'],
      ['me','','再加一个「在线」，只看页面已打开、占着内存的，行上带 × 能关。'],
      ['ai','','加上了：绿色闪电就是「在线」，像浏览器标签页一样中键点行就能关。正在回复的行会显示「正在回复…」，点 × 或中键直接关，不弹提醒。点「全部」恢复完整列表。']],
  a2:[['ai','','本时段额度已用完，约 2 小时后重置。可以切到有余量的账号继续。']],
  a3:[['me','','帮我把这张图里的文字提取出来。'],
      ['ai','','提取好了，一共 14 行，需要我整理成表格吗？']],
  a4:[['ai','','登录态已失效，重新登录后这里会恢复。']],
  a5:[['me','','这段排序为什么慢？'],
      ['ai','','瓶颈在比较函数里反复算权重。把权重预计算好，时间复杂度回到 O(n log n)。']],
  a6:[['ai','','标题给你三个版本，第二个更抓人：「三天，我把侧栏改了四版」。']],
  a7:[['ai','','claude --model sonnet 已就绪，等待输入。']]
};
var REPLIES = ['收到，我处理一下。','好，这个思路没问题，继续。','已经记下了，还有别的吗？','明白，我按这个方向调整。'];

var TODOS = [
  {id:'td1', text:'验证闲置 5 分钟自动刷新', done:false, source:'AI · Muse 主号'},
  {id:'td2', text:'多行待办只划一条线\nShift+Enter 换行不拆条', done:false},
  {id:'td3', text:'撤销新增回填到输入框', done:true},
  {id:'td4', text:'Windows 包发直链，keep 做备份', done:true}
];
var TRASH_TODOS = [
  {id:'tdx1', text:'旧版侧栏宽度方案（268px 写死）', done:false, deletedAt:'昨天 22:14'}
];
var NOTES = [
  {id:'nt1', title:'Stack 界面方向', pinned:true, time:'今天 21:52',
   body:'## 方向\n- iOS 风：框架黑白灰，内容用系统色点缀，默认浅色\n- 左侧平台图标列筛选，消息不带头像\n- **在线**只看已打开占内存的会话，× 或中键点行关闭\n\n- [x] 左侧栏换官方图标\n- [x] 设置页 iOS 分组列表\n- [ ] 待办 / 笔记完善\n\n> 状态图形化，去掉小字说明。\n\n`Shift+Enter` 多行一条，粘贴多行自动拆分。'},
  {id:'nt2', title:'代理分配', pinned:false, time:'昨天 23:10', source:'AI · Gemini Pro',
   body:'- Muse 主号走香港 01\n- GPT 走东京，Gemini 走新加坡\n- 国内站点直连，别绕代理'},
  {id:'nt3', title:'侧栏备忘', pinned:false, time:'周一 09:41',
   body:'左侧图标列按平台筛选；绿色闪电「在线」只看已打开占内存的会话，行上 × 或中键点行关闭释放。\n正在回复时行上显示「正在回复…」，关闭直接释放，不提醒。\n\n---\n闲置 5 分钟切入自动刷新。'}
];
var TRASH_NOTES = [
  {id:'ntx1', title:'旧代理分配表', body:'Muse 走美西，GPT 走法兰克福（已弃用）', time:'周日 20:03', deletedAt:'昨天 21:40'}
];
var TODO_BOOKS = [
  {id:'tb1', name:'日常待办', todos:null, trash:null},
  {id:'tb2', name:'Stack 开发', trash:[],
   todos:[{id:'tdb1', text:'真机验证在线列表中键关闭', done:false, source:'AI · Muse 主号'},
          {id:'tdb2', text:'代理池每池自动选优真机回归', done:false},
          {id:'tdb3', text:'整理 .maam 备份导入用例', done:true}]}
];
var NOTE_BOOKS = [
  {id:'nb1', name:'我的笔记本', notes:null, trash:null},
  {id:'nb2', name:'提示词', trash:[],
   notes:[{id:'ntb1', title:'代码审查提示词', pinned:true, time:'昨天 20:15', source:'AI · GPT Plus',
           body:'先列问题再给改法；每条问题标注文件与行号。'},
          {id:'ntb2', title:'周报模板', pinned:false, time:'周一 10:02',
           body:'本周完成 / 下周计划 / 风险与阻塞'}]}
];
var DOWNLOADS = [
  {id:'d1', name:'Stack精简版-安装包.zip', size:'48.2 MB', pct:62, state:'downloading', from:'Muse 主号'},
  {id:'d2', name:'Stack 界面截图.png', size:'2.4 MB', pct:100, state:'done', from:'Muse 主号'},
  {id:'d3', name:'需求文档.pdf', size:'1.1 MB', pct:100, state:'done', from:'多 AI 协同群'},
  {id:'d4', name:'导出数据-全部账号.json', size:'860 KB', pct:34, state:'downloading', from:'备份迁移'},
  {id:'d5', name:'模型对比表.xlsx', size:'312 KB', pct:0, state:'failed', from:'GPT Plus'}
];
var SETTINGS = {
  density:'cozy', fontSize:'normal', reduceMotion:false,
  notify:true, notifySound:true, desktopNotify:true, dnd:false, groupNotify:'all', badge:true,
  autoRefresh:true, sort:'recent',
  language:'zh',
  relayEnable:false, relayUrl:'https://api.example.net/v1', relayToken:'',
  browserBridge:false, bridgePort:'18789',
  computerControl:false, computerApprove:true, siteAdapt:true,
  translationEngine:'free', translationLang:'zh', translationSecondary:'en',
  tray:false, preventSleep:false, downloadDir:'~/Downloads/Stack',
  globalShortcut:'CommandOrControl+Shift+M',
  uiZoom:100, glassBlur:28, perfMode:false,
  railPlatforms:{group:true,Muse:true,gpt:true,gemini:true,ds:true,doubao:false,ext:false},
  autoApprove:false,
  syncIntervalMin:15,
  replyNotify:true, replySound:true, soundVolume:85, soundPreset:'crystal', customSound:'',
  notifyBgOnly:true, feishuNotify:false, feishuWebhook:'',
  hubUrl:'https://hub.example.com', hubToken:'muse-main', diagSummary:''
};

var TEMPLATES = [
  {id:'tp1', name:'代码审查', body:'请审查这段代码：先列问题，再给改法，每条标注位置。'},
  {id:'tp2', name:'总结要点', body:'把上面的内容总结成三点，每点一句话。'},
  {id:'tp3', name:'翻译润色', body:'把这段话译成英文，语气正式、简洁。'}
];
var SITE_RULES = [
  {id:'sr1', site:'claude.ai', rule:'回复完成检测 · 额度读取', on:true},
  {id:'sr2', site:'chatgpt.com', rule:'回复完成检测 · 限额提示识别', on:true},
  {id:'sr3', site:'gemini.google.com', rule:'回复完成检测', on:true},
  {id:'sr4', site:'chat.deepseek.com', rule:'回复完成检测', on:false}
];
var state = {
  theme:'light', themeMode:'light', query:'', activeId:'a1',
  filter:'all', loadingId:null, openIds:['g1','a1','a2','a3'], generating:{}, working:{a3:true}, statusTexts:{a3:'正在检测…'},
  view:'chats', stageOpen:false, drawer:false, addMember:false,
  listW:268, /* effective column width right now (remembered width, clamped) */
  panelWs:{list:268, dl:322, todo:368, notes:368, detail:304, logs:420},
  justAdded:null,
  panel:null, panelTab:'todo', noteId:null, todoEditId:null, setQuery:'',
  todoDraft:'', todoShowDone:true, todoShowTrash:false, noteShowTrash:false,
  notePreview:false, purgeArm:null, segFrom:null, noteJustCreated:null,
  syncState:'synced', syncTime:'21:52', unsynced:0,
  showFeishu:false, showHub:false, diagPreview:'', diagReportId:'',
  plus:false, settings:false, setCat:'general',
  modal:null, cmd:false, cmdQuery:'', cmdIndex:0,
  testingIds:{}, testingAll:false, todoBookId:'tb1', noteBookId:'nb1', drafts:{a2:'额度重置后，继续刚才那个方案…'}, exited:false
};
function acc(id){ for(var i=0;i<ACCOUNTS.length;i++) if(ACCOUNTS[i].id===id) return ACCOUNTS[i]; return ACCOUNTS[0]; }
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function unreadOf(provId){
  var n=0; ACCOUNTS.forEach(function(a){ if(provId==='all'||a.prov===provId) n+=a.unread; }); return n;
}
function stateLabel(a){ return a.state==='online'?'登录正常':a.state==='limited'?'已限额':'登录态失效'; }
function uid(p){ return p+Date.now().toString(36)+Math.floor(Math.random()*999); }
function emptyHtml(icon, title, sub, btns){
  return '<div class="empty-state"><div class="empty-ic grey">'+icon+'</div>'+
    '<div class="empty-t">'+title+'</div>'+
    (sub?'<div class="empty-s">'+sub+'</div>':'')+
    (btns?'<div class="empty-ops">'+btns+'</div>':'')+'</div>';
}
function emptyBtn(act, label, primary, extra){
  return '<button class="btn btn-sm'+(primary?' btn-primary':'')+'" data-empty-act="'+act+'"'+(extra||'')+'>'+label+'</button>';
}

/* ---------------- shared pieces ---------------- */
function avatarHtml(a, cls){
  var p = prov(a.prov);
  var micro = a.prov==='group'||a.prov==='ext' ? '' :
    '<span class="micro" style="color:'+p.color+'">'+esc(p.letter)+'</span>';
  /* 状态点接真状态：绿点=页面真打开（warm 在线）；未打开不显示。
     限额橙点同样只在打开时；登录失效红点常显（真状态）。 */
  var pip = a.unread>0 ? '<span class="badge">'+a.unread+'</span>'
    : (a.warm || a.state==='offline')
      ? '<span class="pip '+a.state+'" title="'+(a.state==='offline'?'登录态失效'
          : a.state==='limited'?'页面已打开 · 额度偏低':'页面已打开（在线）')+'"></span>'
      : '';
  return '<div class="avatar '+(cls||'')+'" style="background:'+a.color+'">'+avatarInner(a)+micro+pip+'</div>';
}
function plainAvatar(a){
  return '<div class="avatar" style="background:'+a.color+'">'+avatarInner(a)+'</div>';
}
function quotaColor(cls){ return cls==='low' ? '#d70015' : cls==='mid' ? '#b25e09' : '#248a3d'; }
var quotaDiagKey = '';
function quotaBarHtml(pct, cls, h, full){
  /* SVG rect paint: div fill (gradient/var/inline %) vanished in WebView2
     three rounds while track+number showed; SVG geometry is independent
     of CSS background/flex painting. Diag probe logs drawn rect size. */
  pct = Math.max(0, Math.min(100, Math.round(pct)));
  var hh = h||4;
  if(IS_TAURI){
    var key = pct+'/'+hh;
    if(quotaDiagKey.indexOf(key)<0){
      quotaDiagKey += key+';';
      setTimeout(function(){
        try{
          var el = document.querySelector('[data-quota-pct="'+pct+'"]');
          var fill = el && el.querySelector('[data-quota-fill]');
          var r = el ? el.getBoundingClientRect() : null;
          var fr = fill ? fill.getBoundingClientRect() : null;
          invoke('record_client_diagnostic_log', {level:'info', category:'quota',
            message:'quota render pct='+pct+' track='+(r?Math.round(r.width)+'x'+Math.round(r.height):'none')+
              ' fill='+(fr?Math.round(fr.width)+'x'+Math.round(fr.height):'none')}).catch(function(){});
        }catch(e){}
      }, 600);
    }
  }
  return '<svg class="quota-track '+cls+'" data-quota-pct="'+pct+'" '+
    'style="display:block;'+(full?'width:100%;flex:none;':'flex:1 1 auto;min-width:40px;')+'height:'+hh+'px" '+
    'viewBox="0 0 100 '+hh+'" preserveAspectRatio="none" aria-hidden="true">'+
    '<rect x="0" y="0" width="100" height="'+hh+'" rx="'+(hh/2)+'" fill="rgba(120,120,128,.20)"></rect>'+
    '<rect data-quota-fill="1" x="0" y="0" width="'+pct+'" height="'+hh+'" rx="'+(hh/2)+'" fill="'+quotaColor(cls)+'"></rect></svg>';
}
function hasQuotaBar(a){
  /* Muse + hark carry quota; GPT/Gemini etc. show none. hark maps to
     prov 'ext', so judge by real providerId, not prov. */
  return !!a.quota && (a.prov==='Muse' || a.providerId==='muse' || a.providerId==='hark');
}
function quotaHtml(a){
  /* only Muse accounts carry a quota bar; GPT / Gemini etc. show none */
  if(!hasQuotaBar(a)) return '';
  var pct = Math.max(0, Math.min(100, Math.round(a.quota.pct)));
  var cls = pct<=15 ? 'low' : pct<=45 ? 'mid' : '';
  /* bar length is the remaining percentage itself: 100% = full track */
  return '<div class="quota" title="'+esc(a.quota.text||('额度剩余 '+pct+'%'))+'">'+
    quotaBarHtml(pct,cls,4)+
    '<span class="quota-text '+cls+'">'+pct+'%</span></div>';
}
function isOpen(id){ return state.openIds.indexOf(id)>=0; }
/* online-list order is stable (space rule): only a new unread message
   moves a session to the front. Clicking/opening, sending, or a reply
   landing in the viewed session never reorders. First open joins at
   the end; close/reopen keeps its slot. Slots live outside ACCOUNTS
   because the adapter rebuilds it on every snapshot. */
var onlineSeqById = {}, onlineFront = 0, onlineTail = 0, prevUnreadById = {};
function moveOnlineToFront(a){ onlineSeqById[a.id] = ++onlineFront; a.onlineSeq = onlineSeqById[a.id]; }
function joinOnlineList(a){
  if(onlineSeqById[a.id]==null) onlineSeqById[a.id] = --onlineTail;
  a.onlineSeq = onlineSeqById[a.id];
}
(function(){
  /* preview seed: unread session first, rest in listed order */
  var seed = {g1:4, a1:3, a2:2, a3:1};
  ACCOUNTS.forEach(function(a){
    a.lastAct = seed[a.id]||0;
    if(seed[a.id]!=null){ onlineSeqById[a.id] = seed[a.id]; a.onlineSeq = seed[a.id]; }
  });
  onlineFront = 4; onlineTail = 0;
})();
function rowHtml(a, i){
  var online = state.filter==='online';
  var generating = !!state.generating[a.id];
  var working = !generating && !!(state.working && state.working[a.id]);
  /* 检测只认状态胶囊：会话行直接显示胶囊文字，替代正在工作/正在回复 */
  var statusText = (state.statusTexts && state.statusTexts[a.id]) || '';
  var pvCls = (statusText || generating || working) ? 'generating' : a.state==='offline' ? 'warn' : a.state==='limited' ? 'limited' : '';
  var pvText = statusText || (generating ? '正在回复…' : working ? '正在工作…' : a.preview);
  return '<div class="row '+(a.id===state.activeId&&state.view==='chats'?'on':'')+' '+(!online&&a.pinned?'pinned':'')+'" data-row="'+a.id+'" role="button" tabindex="0" style="--i:'+Math.min(i||0,9)+'">'+
    avatarHtml(a)+
    '<div class="row-body"><div class="row-top">'+
      '<span class="row-name">'+esc(a.name)+'</span>'+
      '<span class="tag '+a.tagCls+'">'+esc(a.tag)+'</span>'+
      '<span class="row-time">'+esc(a.time)+'</span></div>'+
    '<div class="row-sub"><span class="preview '+pvCls+'">'+esc(pvText)+'</span>'+
      (online ? ''
        : '<button class="pin-btn '+(a.pinned?'pinned':'')+'" data-pin="'+a.id+'" title="'+(a.pinned?'取消置顶':'置顶会话')+'">'+
          ICON.pin+'<span>'+(a.pinned?'已置顶':'置顶')+'</span></button>')+'</div>'+
    quotaHtml(a)+'</div>'+
    (online
      ? '<button class="row-close" data-close-session="'+a.id+'" aria-label="关闭「'+esc(a.name)+'」会话" title="关闭会话（释放内存，不删账号）· 中键点这一行也可关闭">'+ICON.x+'</button>'
      : '')+'</div>';
}
/* 会话手动排序：后端无排序字段，顺序存 localStorage（与置顶同为桌面本地状态）。
   置顶仍排最前，手动顺序在置顶组/普通组内生效；「在线」保持活动堆栈序不参与。 */
function sessionOrder(){
  try{ var v = JSON.parse(localStorage.getItem('maam.desktop.sessionOrder')||'[]');
    return Array.isArray(v) ? v.filter(function(x){return typeof x==='string';}) : []; }
  catch(e){ return []; }
}
function saveSessionOrder(ids){
  try{ localStorage.setItem('maam.desktop.sessionOrder', JSON.stringify(ids)); }catch(e){}
}
var suppressRowClickUntil = 0;
function visibleAccounts(){
  var q = state.query.trim().toLowerCase();
  var list = ACCOUNTS.filter(function(a){
    if(state.filter==='online'){ if(!isOpen(a.id)) return false; }
    else if(state.filter!=='all' && a.prov!==state.filter) return false;
    if(q && (a.name+' '+prov(a.prov).label+' '+a.tag+' '+(a.email||'')).toLowerCase().indexOf(q)<0) return false;
    return true;
  });
  if(state.filter==='online'){
    /* stable stack order (see onlineSeqById); pinning does not apply here */
    return list.slice().sort(function(x,y){
      return ((onlineSeqById[y.id]!=null?onlineSeqById[y.id]:y.onlineSeq)||0)-
             ((onlineSeqById[x.id]!=null?onlineSeqById[x.id]:x.onlineSeq)||0);
    });
  }
  var order = sessionOrder(), snapIdx = {};
  ACCOUNTS.forEach(function(a,i){ snapIdx[a.id]=i; });
  var sorted = list.slice().sort(function(x,y){
    var p = (y.pinned?1:0)-(x.pinned?1:0); if(p) return p;
    var xi = order.indexOf(x.id), yi = order.indexOf(y.id);
    if(xi<0) xi = 100000 + (snapIdx[x.id]||0);
    if(yi<0) yi = 100000 + (snapIdx[y.id]||0);
    return xi-yi;
  });
  return sorted;
}
function switchHtml(key, label){
  return '<button class="switch '+(SETTINGS[key]?'on':'')+'" data-switch="'+key+'" aria-label="'+esc(label)+'"></button>';
}
function segHtml(id, opts, cur){
  return '<div class="seg" data-seg="'+id+'"><span class="sthumb"></span>'+
    opts.map(function(o){
      return '<button data-seg-val="'+o[0]+'" class="'+(o[0]===cur?'on':'')+'">'+o[1]+'</button>';
    }).join('')+'</div>';
}
function setRow(label, desc, control){
  return '<div class="set-row"><div class="set-main"><div class="set-label">'+label+'</div>'+
    (desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+control+'</div>';
}
function setNavRow(label, desc, nav, val){
  return '<button class="set-row clickable" data-set-nav="'+nav+'"><div class="set-main"><div class="set-label">'+label+'</div>'+
    (desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+
    (val?'<span class="set-val">'+esc(val)+'</span>':'')+'<span class="chev">'+ICON.chevR+'</span></button>';
}

/* ---------------- chrome: topbar / rail ---------------- */
function topbarHtml(){
  var dlActive = DOWNLOADS.some(function(d){return d.state==='downloading';});
  return '<header class="topbar">'+
    '<div class="tb-left"><button class="logo" id="logo-btn" title="回到会话"><img src="data:image/webp;base64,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YWNrZXQgYmVnaW49Iu+7vyIgaWQ9Ilc1TTBNcENlaGlIenJlU3pOVGN6a2M5ZCI/Pjx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iPjxyZGY6UkRGIHhtbG5zOnJkZj0iaHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4LW5zIyI+PHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6aXB0Y0V4dD0iaHR0cDovL2lwdGMub3JnL3N0ZC9JcHRjNHhtcEV4dC8yMDA4LTAyLTI5LyIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiBpcHRjRXh0OkRpZ2l0YWxTb3VyY2VUeXBlPSJodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhIj48ZGM6cHVibGlzaGVyPjxyZGY6QmFnPjxyZGY6bGk+TWV0YTwvcmRmOmxpPjwvcmRmOkJhZz48L2RjOnB1Ymxpc2hlcj48L3JkZjpEZXNjcmlwdGlvbj48L3JkZjpSREY+PC94OnhtcG1ldGE+PD94cGFja2V0IGVuZD0idyI/PgBDMlBBqEkAAAAASadqdW1iAAAAHmp1bWRjMnBhABEAEIAAAKoAOJtxA2MycGEAAABJgWp1bWIAAABHanVtZGMybWEAEQAQgAAAqgA4m3EDdXJuOmMycGE6YzIyMGE2ZjctMTUzNC0wMGNhLTEwZDItNDBhMjZmM2Y3NDVlAAAAQ1dqdW1iAAAAKGp1bWRjMmNzABEAEIAAAKoAOJtxA2MycGEuc2lnbmF0dXJlAAAAQydjYm9y0oRZAq2iASYYIVkCpTCCAqEwggJGoAMCAQICBiAmEAICAjAKBggqhkjOPQQDAjCBmDELMAkGA1UEBhMCVVMxEzARBgNVBAgMCkNhbGlmb3JuaWExEzARBgNVBAcMCk1lbmxvIFBhcmsxDTALBgNVBAoMBE1ldGExJzAlBgNVBAsMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczEnMCUGA1UEAwweTWV0YSBNZWRpYSBQcm9jZXNzaW5nIFNlcnZpY2VzMB4XDTI2MTAwMjIyMDE1M1oXDTI3MTAwMjIyMDE1M1owgZgxCzAJBgNVBAYTAlVTMRMwEQYDVQQIDApDYWxpZm9ybmlhMRMwEQYDVQQHDApNZW5sbyBQYXJrMQ0wCwYDVQQKDARNZXRhMScwJQYDVQQLDB5NZXRhIE1lZGlhIFByb2Nlc3NpbmcgU2VydmljZXMxJzAlBgNVBAMMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABNPRAskrz3iabof7IGzDEwHc/u61T2V4pOdbBHX/8J1o5LiwkoYzzdn3Ojs8i1vmqTSiZutuD6lngZ57wcSTscijejB4MAwGA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgeAMBgGA1UdJQEB/wQOMAwGCisGAQQBg+heAgEwHQYDVR0OBBYEFE/POlANOnzO2taFd+PGbK4FH8EDMB8GA1UdIwQYMBaAFLIO9X0ZXN2Gle+mMsAmzIEIVk77MAoGCCqGSM49BAMCA0kAMEYCIQCOa9+GoraiwC9jBRC+Pd6UjwB3UtxXzYciKd123N6/wgIhAOjUUJFBtWeDOknELfSn0uoZRz8ZG8YWMJXXvsWDmF25omNwYWRZQBoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABkcGFkMkIAAPZYQJFdRd3pEy8RWwSSZGpiStUpFEYmiaN4e0RLAARVbqH8AQJwnFzyO3C/Hytouk1kxkTGU0NOmLxYtzl3/g+o8VoAAAIpanVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAfpjYm9ypmppbnN0YW5jZUlEeCQ2MTJiYWEyZC1mYzUyLTc1YjgtMTQ5Mi00YzkwMzVjOGE0ZTB0Y2xhaW1fZ2VuZXJhdG9yX2luZm+iZG5hbWV1TWV0YSBNZWRpYSBGb3VuZGF0aW9ua3NwZWNWZXJzaW9uZTIuNC4wcmNyZWF0ZWRfYXNzZXJ0aW9uc4KiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIG50tXmKzgCjxbVcslnomLda//OFokXanhq4HExr+DnKomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIFVOjjhgsrYKP6l+8Mc+oSS5k83DuF5N3ej4YEZpsjh4c2dhdGhlcmVkX2Fzc2VydGlvbnOBomN1cmx4R3NlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhZGhhc2hYIPp83mHmSTEunNupWlKRnovTASMgB5Qii1KVPQaVht28aXNpZ25hdHVyZXgZc2VsZiNqdW1iZj1jMnBhLnNpZ25hdHVyZWNhbGdmc2hhMjU2AAADsmp1bWIAAAApanVtZGMyYXMAEQAQgAAAqgA4m3EDYzJwYS5hc3NlcnRpb25zAAAAAa5qdW1iAAAAXmp1bWRqc29uABEAEIAAAKoAOJtxE2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhAAAAABhjMnNoNdhr/SFzOGTvmkNL/QMO0QAAAUhqc29ueyJAY29udGV4dCI6eyJAdm9jYWIiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiIsIm1ldGEiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiJ9LCJAdHlwZSI6Im1ldGE6R2VuZXJhdGVkTWVkaWFQcm92ZW5hbmNlIiwibWV0YTpwcm92ZW5hbmNlVXJuIjoidXJuOnV1aWQ6MDJhOGZiN2MtM2FjZi00N2YxLTg5MGEtMTY4NmRkMzk5OWYxIiwibWV0YTpzY2hlbWEiOiJjb20ubWV0YS5nZW5lcmF0ZWQtbWVkaWEtcHJvdmVuYW5jZSIsIm1ldGE6c2NoZW1hVmVyc2lvbiI6MX0AAAC0anVtYgAAAEBqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmhhc2guZGF0YQAAAAAYYzJzaC1QbggZ5Fc3wOQkhWzAkgUAAABsY2JvcqRqZXhjbHVzaW9uc4GiZXN0YXJ0GYCYZmxlbmd0aBlJp2NhbGdmc2hhMjU2ZGhhc2hYIOpJb1cczHdSjz8GSYF88H2BmItW3ykhoi17SFVHb98gY3BhZEwAAAAAAAAAAAAAAAAAAAEfanVtYgAAAEFqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmFjdGlvbnMudjIAAAAAGGMyc2h7hdpFgPUTx+fiLu+hNJCpAAAA1mNib3KiZ2FjdGlvbnOBpGZhY3Rpb25sYzJwYS5jcmVhdGVkcWRpZ2l0YWxTb3VyY2VUeXBleEZodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhbXNvZnR3YXJlQWdlbnSiZG5hbWVnTWV0YSBBSWd2ZXJzaW9uYTFkd2hlbsB0MjAyNi0xMi0yNlQxNTowMTowMFpyYWxsQWN0aW9uc0luY2x1ZGVk9QA=" alt="Stack"></button>'+
      '<span class="tb-title">Stack</span>'+
      '<nav class="tb-chips'+(enterFlags.view?' switch-in':'')+'"><span class="tb-pill" id="tb-pill"></span>'+
        '<button class="tb-chip '+(state.view==='contacts'?'on':enterFlags.prevView==='contacts'?'was-on':'')+'" data-view="contacts">通讯录</button>'+
        '<button class="tb-chip '+(state.view==='pools'?'on':enterFlags.prevView==='pools'?'was-on':'')+'" data-view="pools">代理池</button>'+
        '<button class="tb-chip '+(state.panel==='logs'?'on':'')+'" id="logs-btn" title="查看 diagnostics.log（tracker 等诊断行）">日志</button>'+
      '</nav></div>'+
    '<div class="tb-right">'+
      '<button class="cmd-pill" id="cmd-btn"><span>命令</span><kbd>Ctrl K</kbd></button>'+
      '<div class="theme-seg'+(enterFlags.themeSwitch?' switch-in':'')+'" role="group" aria-label="主题切换"><span class="tthumb" id="tthumb"></span>'+
        '<button data-theme-set="light" class="'+(state.themeMode==='light'?'on':'')+'" title="白天">'+ICON.sun+'</button>'+
        '<button data-theme-set="dark" class="'+(state.themeMode==='dark'?'on':'')+'" title="夜晚">'+ICON.moon+'</button>'+
        '<button data-theme-set="auto" class="'+(state.themeMode==='auto'?'on':'')+'" title="跟随系统">'+ICON.auto+'</button></div>'+
      '<button class="icon-btn '+(state.panel==='dl'?'on':'')+(enterFlags.panelSwitch==='dl'?' switch-in':'')+'" id="dl-btn" title="下载管理" style="position:relative">'+ICON.download+
        (dlActive?'<span class="bdot" style="position:absolute;top:4px;right:4px;width:7px;height:7px;border-radius:50%;background:var(--badge)"></span>':'')+'</button>'+
      '<div class="win-capsule" role="group" aria-label="窗口控制">'+
        '<button id="win-min" title="最小化" aria-label="最小化"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg></button>'+
        '<button id="win-max" title="最大化 / 还原" aria-label="最大化或还原"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5.5" y="5.5" width="13" height="13" rx="2"/></svg></button>'+
        '<button id="win-close" class="win-close" title="关闭（真退出）" aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>'+
      '</div>'+
    '</div></header>';
}
function railFilters(){
  return [PROVIDERS[0], {id:'online', label:'在线'}].concat(PROVIDERS.slice(1));
}
function railShown(id){
  return !SETTINGS.railPlatforms || SETTINGS.railPlatforms[id]!==false;
}
function railHtml(){
  var btns = railFilters().filter(function(p){
    if(p.id==='all' || p.id==='online') return true;
    return railShown(p.id);
  }).map(function(p){
    var badge = p.id==='online'
      ? (state.openIds.length?'<span class="badge online-count" title="在线会话数">'+state.openIds.length+'</span>':'')
      : (unreadOf(p.id)>0?'<span class="badge">'+unreadOf(p.id)+'</span>':'');
    var tile = p.id==='all'
      ? '<span class="rail-tile tile-all">'+ICON.grid+'</span>'
      : p.id==='online'
        ? '<span class="rail-tile tile-online">'+ICON.bolt+'</span>'
        : p.id==='group'
          ? '<span class="rail-tile tile-group">'+ICON.users+'</span>'
          : '<span class="rail-tile'+(p.id==='ext'?' tile-ext':'')+provTileCls(p)+'" style="background:'+p.color+'">'+provIcon(p)+'</span>';
    var fixed = p.id==='all' || p.id==='online';
    return '<button class="rail-btn '+(state.view==='chats'&&state.filter===p.id?'on':'')+
      (state.view==='chats'&&state.filter===p.id&&enterFlags.railSwitch?' switch-in':'')+
      (state.justAdded===p.id?' just-added':'')+'" data-filter="'+p.id+'"'+
      ' title="'+(p.id==='online'?'在线 · 已打开占内存的会话'
        : fixed ? esc(p.label) : esc(p.label)+' · 右键编辑')+
      '" aria-label="只看'+esc(p.label)+'会话">'+
      '<span style="position:relative;display:inline-flex">'+tile+badge+'</span>'+
      '<span class="rail-label">'+esc(p.label)+'</span></button>';
  }).join('');
  var addBtn = '<button class="rail-btn rail-add" id="rail-add-btn"'+
    ' title="添加平台到左栏" aria-label="添加平台">'+
    '<span class="rail-tile tile-add">'+ICON.plus+'</span>'+
    '<span class="rail-label">添加</span></button>';
  return '<aside class="rail">'+
    '<nav class="rail-nav" data-scroll="rail" aria-label="筛选会话"><span class="rail-pill" id="rail-pill"></span>'+btns+addBtn+'</nav>'+
    '<div class="rail-foot">'+
      '<button class="rail-util" id="settings-btn" title="设置与外观"><span class="rail-ic ic-settings">'+ICON.gear+'</span><span>设置</span></button>'+
    '</div></aside>';
}

/* ---------------- chats view ---------------- */
/* downloads / todo / notes / account detail / logs live in the list
   column: opening one swaps the column's content and the stage (真
   WebView) narrows via geometry sync. No back/title/close head:
   re-clicking the same button, or clicking a left-rail platform
   icon, returns to the session list. Panels are mutually exclusive. */
function leftPanelKind(){
  if(state.panel==='dl') return 'dl';
  if(state.panel==='todo') return 'todo';
  if(state.panel==='notes') return 'notes';
  if(state.panel==='logs') return 'logs';
  if(state.drawer && state.activeId) return 'detail';
  return null;
}
function leftPanelHtml(kind){
  var title, inner;
  if(kind==='dl'){ title = '下载管理'; inner = dlPanelHtml(); }
  else if(kind==='todo' || kind==='notes'){
    title = kind==='todo' ? '待办' : '笔记';
    inner = todoPanelHtml();
  } else if(kind==='logs'){ title = '日志'; inner = logPanelHtml(); }
  else {
    var a = acc(state.activeId);
    title = a.prov==='group' ? '群聊设置' : '账号详情';
    inner = drawerHtml(a);
  }
  return '<section class="listcol left-panel'+(enterFlags.leftPanel?' enter':'')+
    '" aria-label="'+title+'">'+
    '<div class="left-panel-body">'+inner+'</div></section>';
}
function listColHtml(){
  var lp = leftPanelKind();
  if(lp) return leftPanelHtml(lp);
  var rows = visibleAccounts();
  var listHtml;
  if(rows.length) listHtml = rows.map(rowHtml).join('');
  else if(state.query)
    listHtml = emptyHtml(ICON.search, '未找到「'+esc(state.query)+'」',
      '没有匹配的账号，换个关键词试试',
      emptyBtn('clear-search','清除搜索',true));
  else if(state.filter==='online')
    listHtml = emptyHtml(ICON.bolt, '没有在线会话',
      '点开任意账号后它会出现在这里，关掉即释放内存',
      emptyBtn('all','查看全部账号',true));
  else if(state.filter!=='all')
    listHtml = emptyHtml(ICON.users, '这个平台还没有账号',
      '新增一个账号后，会话会出现在这里',
      emptyBtn('new-account','新增账号',true,' data-prov="'+state.filter+'"')+
      emptyBtn('all','查看全部'));
  else
    listHtml = emptyHtml(ICON.users, '还没有账号',
      '新增第一个账号，开始多账号并行',
      emptyBtn('new-account','新增账号',true,' data-prov="Muse"'));
  return '<section class="listcol'+(enterFlags.listReturn?' list-return':'')+'">'+
    '<div class="searchbar"><div class="searchbox">'+ICON.search+
      '<input id="search" type="text" placeholder="搜索账号" value="'+esc(state.query)+'" autocomplete="off">'+
      (state.query?'<button class="search-clear" id="search-clear" aria-label="清除">'+ICON.x+'</button>':'')+
      '</div>'+
      '<button class="plus-btn" id="plus-btn" title="新增">'+ICON.plus+'</button></div>'+
    '<div class="list-scroll'+(enterFlags.listEnter?' list-enter':'')+
      (enterFlags.chatSwitched?' chat-switched':'')+'" id="list-scroll" data-scroll="list"'+
      ' style="--dir:'+(enterFlags.listDir||1)+'">'+listHtml+'</div>'+
  '</section>';
}
function msgHtml(m, i){
  var me = m[0]==='me', kind = m[3]||'text';
  var who = (!me && m[1]) ? '<div class="msg-who">'+esc(m[1])+'</div>' : '';
  var inner;
  if(kind==='file'){
    inner = '<div class="msg-file"><span class="dl-ic">'+esc(m[4]||'文件')+'</span><span><div style="font-weight:600">'+esc(m[2])+'</div>'+
      '<div style="font-size:12px;opacity:.65">'+esc(m[5]||'')+'</div></span></div>';
  } else if(kind==='image'){
    inner = '<div class="msg-img" style="background:'+esc(m[4]||'#888')+'"></div>';
  } else if(kind==='voice'){
    inner = '<span class="voice-bubble">'+ICON.mic.replace('class="ic"','class="ic" style="width:16px;height:16px"')+'语音 '+esc(m[2])+'</span>';
  } else {
    inner = esc(m[2]).replace(/\n/g,'<br>');
  }
  return '<div class="msg '+(me?'me':'')+'" style="animation-delay:'+(i*45)+'ms">'+
    '<div class="msg-body">'+who+'<div class="bubble">'+inner+'</div></div></div>';
}
function stageHtml(){
  if(!state.activeId){
    return '<main class="stage"><div class="stage-empty">'+
      '<img class="empty-logo" src="data:image/webp;base64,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YWNrZXQgYmVnaW49Iu+7vyIgaWQ9Ilc1TTBNcENlaGlIenJlU3pOVGN6a2M5ZCI/Pjx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iPjxyZGY6UkRGIHhtbG5zOnJkZj0iaHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4LW5zIyI+PHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6aXB0Y0V4dD0iaHR0cDovL2lwdGMub3JnL3N0ZC9JcHRjNHhtcEV4dC8yMDA4LTAyLTI5LyIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiBpcHRjRXh0OkRpZ2l0YWxTb3VyY2VUeXBlPSJodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhIj48ZGM6cHVibGlzaGVyPjxyZGY6QmFnPjxyZGY6bGk+TWV0YTwvcmRmOmxpPjwvcmRmOkJhZz48L2RjOnB1Ymxpc2hlcj48L3JkZjpEZXNjcmlwdGlvbj48L3JkZjpSREY+PC94OnhtcG1ldGE+PD94cGFja2V0IGVuZD0idyI/PgBDMlBBqEkAAAAASadqdW1iAAAAHmp1bWRjMnBhABEAEIAAAKoAOJtxA2MycGEAAABJgWp1bWIAAABHanVtZGMybWEAEQAQgAAAqgA4m3EDdXJuOmMycGE6YzIyMGE2ZjctMTUzNC0wMGNhLTEwZDItNDBhMjZmM2Y3NDVlAAAAQ1dqdW1iAAAAKGp1bWRjMmNzABEAEIAAAKoAOJtxA2MycGEuc2lnbmF0dXJlAAAAQydjYm9y0oRZAq2iASYYIVkCpTCCAqEwggJGoAMCAQICBiAmEAICAjAKBggqhkjOPQQDAjCBmDELMAkGA1UEBhMCVVMxEzARBgNVBAgMCkNhbGlmb3JuaWExEzARBgNVBAcMCk1lbmxvIFBhcmsxDTALBgNVBAoMBE1ldGExJzAlBgNVBAsMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczEnMCUGA1UEAwweTWV0YSBNZWRpYSBQcm9jZXNzaW5nIFNlcnZpY2VzMB4XDTI2MTAwMjIyMDE1M1oXDTI3MTAwMjIyMDE1M1owgZgxCzAJBgNVBAYTAlVTMRMwEQYDVQQIDApDYWxpZm9ybmlhMRMwEQYDVQQHDApNZW5sbyBQYXJrMQ0wCwYDVQQKDARNZXRhMScwJQYDVQQLDB5NZXRhIE1lZGlhIFByb2Nlc3NpbmcgU2VydmljZXMxJzAlBgNVBAMMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABNPRAskrz3iabof7IGzDEwHc/u61T2V4pOdbBHX/8J1o5LiwkoYzzdn3Ojs8i1vmqTSiZutuD6lngZ57wcSTscijejB4MAwGA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgeAMBgGA1UdJQEB/wQOMAwGCisGAQQBg+heAgEwHQYDVR0OBBYEFE/POlANOnzO2taFd+PGbK4FH8EDMB8GA1UdIwQYMBaAFLIO9X0ZXN2Gle+mMsAmzIEIVk77MAoGCCqGSM49BAMCA0kAMEYCIQCOa9+GoraiwC9jBRC+Pd6UjwB3UtxXzYciKd123N6/wgIhAOjUUJFBtWeDOknELfSn0uoZRz8ZG8YWMJXXvsWDmF25omNwYWRZQBoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABkcGFkMkIAAPZYQJFdRd3pEy8RWwSSZGpiStUpFEYmiaN4e0RLAARVbqH8AQJwnFzyO3C/Hytouk1kxkTGU0NOmLxYtzl3/g+o8VoAAAIpanVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAfpjYm9ypmppbnN0YW5jZUlEeCQ2MTJiYWEyZC1mYzUyLTc1YjgtMTQ5Mi00YzkwMzVjOGE0ZTB0Y2xhaW1fZ2VuZXJhdG9yX2luZm+iZG5hbWV1TWV0YSBNZWRpYSBGb3VuZGF0aW9ua3NwZWNWZXJzaW9uZTIuNC4wcmNyZWF0ZWRfYXNzZXJ0aW9uc4KiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIG50tXmKzgCjxbVcslnomLda//OFokXanhq4HExr+DnKomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIFVOjjhgsrYKP6l+8Mc+oSS5k83DuF5N3ej4YEZpsjh4c2dhdGhlcmVkX2Fzc2VydGlvbnOBomN1cmx4R3NlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhZGhhc2hYIPp83mHmSTEunNupWlKRnovTASMgB5Qii1KVPQaVht28aXNpZ25hdHVyZXgZc2VsZiNqdW1iZj1jMnBhLnNpZ25hdHVyZWNhbGdmc2hhMjU2AAADsmp1bWIAAAApanVtZGMyYXMAEQAQgAAAqgA4m3EDYzJwYS5hc3NlcnRpb25zAAAAAa5qdW1iAAAAXmp1bWRqc29uABEAEIAAAKoAOJtxE2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhAAAAABhjMnNoNdhr/SFzOGTvmkNL/QMO0QAAAUhqc29ueyJAY29udGV4dCI6eyJAdm9jYWIiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiIsIm1ldGEiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiJ9LCJAdHlwZSI6Im1ldGE6R2VuZXJhdGVkTWVkaWFQcm92ZW5hbmNlIiwibWV0YTpwcm92ZW5hbmNlVXJuIjoidXJuOnV1aWQ6MDJhOGZiN2MtM2FjZi00N2YxLTg5MGEtMTY4NmRkMzk5OWYxIiwibWV0YTpzY2hlbWEiOiJjb20ubWV0YS5nZW5lcmF0ZWQtbWVkaWEtcHJvdmVuYW5jZSIsIm1ldGE6c2NoZW1hVmVyc2lvbiI6MX0AAAC0anVtYgAAAEBqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmhhc2guZGF0YQAAAAAYYzJzaC1QbggZ5Fc3wOQkhWzAkgUAAABsY2JvcqRqZXhjbHVzaW9uc4GiZXN0YXJ0GYCYZmxlbmd0aBlJp2NhbGdmc2hhMjU2ZGhhc2hYIOpJb1cczHdSjz8GSYF88H2BmItW3ykhoi17SFVHb98gY3BhZEwAAAAAAAAAAAAAAAAAAAEfanVtYgAAAEFqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmFjdGlvbnMudjIAAAAAGGMyc2h7hdpFgPUTx+fiLu+hNJCpAAAA1mNib3KiZ2FjdGlvbnOBpGZhY3Rpb25sYzJwYS5jcmVhdGVkcWRpZ2l0YWxTb3VyY2VUeXBleEZodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhbXNvZnR3YXJlQWdlbnSiZG5hbWVnTWV0YSBBSWd2ZXJzaW9uYTFkd2hlbsB0MjAyNi0xMi0yNlQxNTowMTowMFpyYWxsQWN0aW9uc0luY2x1ZGVk9QA=" alt="">'+
      '<h2>没有选中的会话</h2>'+
      '<p>从左侧列表点开一个账号，它会出现在这里；在线会话关完后也会回到这里。</p>'+
      '<div class="empty-ops">'+
        '<button class="btn btn-primary" data-empty-act="all">查看全部账号</button>'+
        '<button class="btn" data-empty-act="new-account" data-prov="Muse">新增账号</button>'+
      '</div></div></main>';
  }
  var a = acc(state.activeId);
  var msgs = (CHATS[a.id]||[]).map(msgHtml).join('')+
    (state.generating[a.id]
      ? '<div class="msg"><div class="msg-body"><div class="bubble typing"><i></i><i></i><i></i></div></div></div>'
      : '');
  var todoOpen = TODOS.filter(function(t){ return !t.done; }).length;
  var isGroup = a.prov==='group';
  return '<main class="stage'+(enterFlags.chat?' chat-enter':'')+'">'+
    '<header class="stage-head">'+
      '<button class="hdr-btn back-btn" id="back-btn" aria-label="返回">'+ICON.back+'</button>'+
      '<span class="stage-title-btn">'+
        '<span class="hdr-pip '+a.state+'"></span>'+
        '<span class="stage-title">'+esc(a.name)+'</span>'+
        (isGroup?'<span class="member-count">'+((a.members||[]).length+1)+' 人</span>':'')+
      '</span>'+
      '<div class="stage-actions">'+
        '<button class="hdr-btn '+(state.panel==='todo'?'on':'')+(enterFlags.panelSwitch==='todo'?' switch-in':'')+'" id="todo-btn" title="待办" aria-label="待办">'+ICON.todo+
          (todoOpen>0?'<span class="bdot"></span>':'')+'</button>'+
        '<button class="hdr-btn '+(state.panel==='notes'?'on':'')+(enterFlags.panelSwitch==='notes'?' switch-in':'')+'" id="note-btn" title="笔记" aria-label="笔记">'+ICON.note+'</button>'+
        '<button class="hdr-btn" id="refresh-btn" title="刷新网页">'+ICON.refresh+'</button>'+
        '<button class="hdr-btn '+(state.drawer?'on':'')+(enterFlags.drawerSwitch?' switch-in':'')+'" id="drawer-btn" title="详情面板">'+ICON.dots+'</button>'+
      '</div></header>'+
    '<div class="chat-scroll" id="chat-scroll"><div class="chat-inner'+(enterFlags.chat?' enter':'')+'">'+
      '<div class="dayline">今天 21:52</div>'+msgs+
    '</div></div>'+
    '<div class="composer"><div class="composer-inner"><div class="comp-box">'+
      '<textarea id="composer" rows="1" placeholder="给 '+esc(a.name)+' 发消息">'+esc(state.drafts[a.id]||'')+'</textarea>'+
      '<div class="comp-row"><div class="comp-tools">'+
        '<button class="hdr-btn" data-comp="attach" title="发送文件">'+ICON.clip+'</button>'+
        '<button class="hdr-btn" data-comp="image" title="发送图片">'+ICON.img+'</button>'+
        '<button class="hdr-btn" data-comp="voice" title="语音消息">'+ICON.mic+'</button></div>'+
        '<span class="comp-hint">Enter 发送 · Shift+Enter 换行</span>'+
        '<button class="send-btn" id="send-btn" disabled><span class="send-txt">发送</span>'+ICON.send+'</button>'+
      '</div></div></div></div>'+
    (state.loadingId===a.id
      ? '<div class="stage-loading" role="status" aria-label="正在加载"><div class="ios-spinner"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>'+
        '<div class="stage-loading-name">'+esc(a.name)+'</div><div class="stage-loading-sub">正在加载…</div></div>'
      : '')+
  '</main>';
}
function statusPill(a){
  return '<span class="status-pill '+a.state+'"><i></i>'+stateLabel(a)+'</span>';
}
function drawerHtml(a){
  if(a.prov==='group') return groupDrawerHtml(a);
  function kv(label, valHtml){
    return '<div class="kv"><span>'+label+'</span><span>'+valHtml+'</span></div>';
  }
  var quotaHtml = '';
  if(hasQuotaBar(a)){
    var qcls = a.quota.pct<=15 ? 'low' : a.quota.pct<=45 ? 'mid' : '';
    var reset = String(a.quota.text||'').split('·')[1];
    quotaHtml = '<div class="d-group quota-card">'+
      '<div class="quota-top"><span class="quota-lab">额度剩余</span>'+
      '<span class="quota-pct '+qcls+'">'+a.quota.pct+'%</span></div>'+
      quotaBarHtml(a.quota.pct,qcls,6,true)+
      (reset?'<div class="quota-note">'+esc(reset.trim())+'</div>':'')+
      '<button class="op-btn" data-op="quota" style="margin-top:10px">额度详情<span class="chev">'+ICON.chevR+'</span></button>'+
    '</div>';
  }
  var cookieOk = a.state!=='offline';
  return '<aside class="drawer open" aria-label="账号详情">'+
    '<div class="drawer-body" data-scroll="drawer">'+
      '<div class="drawer-hero">'+
        '<div class="avatar" style="background:'+a.color+'">'+avatarInner(a)+'</div>'+
        '<div class="drawer-name">'+esc(a.name)+'</div>'+
        statusPill(a)+
      '</div>'+
      '<div class="d-group">'+
        kv(a.prov==='ext'?'接口 / 命令':'账号', esc(a.email||'未绑定'))+
        kv('平台', esc(prov(a.prov).label))+
        kv('代理', esc(proxyLabel(a.proxy)))+
        (a.frontProxy ? kv('前置代理（优先）', esc(a.frontProxy.proto+' · '+a.frontProxy.host+':'+a.frontProxy.port)) : '')+
        '<button class="kv-btn" data-op="tz"><span>时区</span><span class="kv-val">'+esc(a.tz||'Asia/Shanghai')+'<span class="chev">'+ICON.chevR+'</span></span></button>'+
        (a.prov==='ext' ? '' :
          kv('Cookie', '<i class="val-dot '+(cookieOk?'ok':'bad')+'"></i>'+(cookieOk?'已保存':'已失效')))+
      '</div>'+
      quotaHtml+
      '<div class="d-group drawer-ops">'+
        '<button class="op-btn" data-op="avatar">头像设置<span class="chev">'+ICON.chevR+'</span></button>'+
        '<button class="op-btn" data-op="settings">账号设置<span class="chev">'+ICON.chevR+'</span></button>'+
        (a.prov==='ext'
          ? '<button class="op-btn" data-op="test-ext">测试连接<span class="chev">'+ICON.chevR+'</span></button>'
          : '<button class="op-btn'+(cookieOk?'':' primary')+'" data-op="relogin">重新登录<span class="chev">'+ICON.chevR+'</span></button>')+
      '</div></div></aside>';
}
function groupDrawerHtml(a){
  var members = (a.members||[]).map(function(id){
    var m = acc(id);
    return '<div class="member-row">'+plainAvatar(m)+
      '<div class="member-main"><div class="member-name">'+esc(m.name)+'</div>'+
      '<div class="member-sub">'+esc(prov(m.prov).label)+' · '+stateLabel(m)+'</div></div>'+
      '<span class="pip '+m.state+'" style="position:static;border:none"></span>'+
      '<button class="icon-act danger" data-member-remove="'+id+'" title="移出群聊">'+ICON.x+'</button></div>';
  }).join('');
  var candidates = ACCOUNTS.filter(function(x){ return x.prov!=='group' && (a.members||[]).indexOf(x.id)<0; });
  var addHtml = state.addMember ?
    '<div class="drawer-sec-t">添加成员</div>'+
    (candidates.length ? '<div class="d-group">'+candidates.map(function(m){
      return '<div class="member-row">'+plainAvatar(m)+
        '<div class="member-main"><div class="member-name">'+esc(m.name)+'</div>'+
        '<div class="member-sub">'+esc(prov(m.prov).label)+'</div></div>'+
        '<button class="btn btn-sm" data-member-add="'+m.id+'">加入</button></div>';
    }).join('')+'</div>' : '<div class="d-desc">所有账号都已在群里</div>') : '';
  return '<aside class="drawer open" aria-label="群聊设置">'+
    '<div class="drawer-body" data-scroll="drawer">'+
      '<div class="drawer-hero">'+
        '<div class="avatar" style="background:'+a.color+'">'+avatarInner(a)+'</div>'+
        '<div class="drawer-name">'+esc(a.name)+'</div>'+
        '<div class="drawer-sub">多 AI 群聊 · '+((a.members||[]).length+1)+' 人（含你）</div>'+
        statusPill(a)+
      '</div>'+
      '<div class="d-group">'+
        '<button class="kv-btn" data-edit-acc="basic"><span>群名称</span><span class="kv-val">'+esc(a.name)+'<span class="chev">'+ICON.chevR+'</span></span></button>'+
      '</div>'+
      '<div class="drawer-sec-t">成员（'+((a.members||[]).length+1)+'）</div>'+
      '<div class="d-group">'+
        '<div class="member-row"><div class="avatar" style="background:#5c5c5c">我</div>'+
          '<div class="member-main"><div class="member-name">我</div><div class="member-sub">群主</div></div></div>'+
        members+
      '</div>'+
      '<div class="d-group drawer-ops"><button class="op-btn center" id="member-add-btn">'+(state.addMember?'收起':'添加成员')+'</button></div>'+
      addHtml+
      '<div class="drawer-sec-t">群资料</div>'+
      '<div class="d-group drawer-ops">'+
        '<button class="op-btn" data-group-lib="kb">群知识库<span class="set-val" style="margin-left:auto">'+((a.kb||[]).length)+' 份</span><span class="chev">'+ICON.chevR+'</span></button>'+
        '<button class="op-btn" data-group-lib="files">群附件<span class="set-val" style="margin-left:auto">'+((a.files||[]).length)+' 个</span><span class="chev">'+ICON.chevR+'</span></button>'+
      '</div>'+
      '</div></aside>';
}

/* ---------------- contacts page ---------------- */
function contactsHtml(){
  var groups = PROVIDERS.slice(1).map(function(p){
    var list = ACCOUNTS.filter(function(a){return a.prov===p.id;});
    if(!list.length) return '';
    var rows = list.map(function(a){
      var isGroup = a.prov==='group';
      var sub = isGroup ? ((a.members||[]).length+1)+' 人（含你）'
        : (a.email||'未绑定邮箱')+' · 代理：'+proxyLabel(a.proxy)+(hasQuotaBar(a)?' · '+a.quota.text:'');
      return '<div class="contact-row" data-contact-open="'+a.id+'">'+avatarHtml(a)+
        '<div class="contact-main"><div class="contact-name">'+esc(a.name)+
          '<span class="tag '+a.tagCls+'">'+esc(a.tag)+'</span></div>'+
          '<div class="contact-sub">'+esc(sub)+'</div></div>'+
        '<span class="set-val">'+(isOpen(a.id)?'页面打开中':'未打开 · '+stateLabel(a))+'</span>'+
        '<div class="contact-ops">'+
          '<button class="icon-act danger" data-contact-remove="'+a.id+'" title="'+(isGroup?'解散群聊':'移除账号')+'">'+ICON.trash+'</button>'+
        '</div></div>';
    }).join('');
    return '<div class="sec-lab">'+p.label+'（'+list.length+'）</div><div class="card">'+rows+'</div>';
  }).join('');
  var online = ACCOUNTS.filter(function(a){return isOpen(a.id);}).length;
  var limited = ACCOUNTS.filter(function(a){return a.state==='limited';}).length;
  var offline = ACCOUNTS.filter(function(a){return a.state==='offline';}).length;
  return '<main class="page"><div class="page-scroll" data-scroll="page"><div class="page-inner'+(enterFlags.view?' enter':'')+'" style="--dir:'+(enterFlags.viewDir||1)+'">'+
    '<div class="page-head"><button class="hdr-btn page-back" data-view="chats" aria-label="返回">'+ICON.back+'</button>'+
      '<span class="page-title">通讯录</span><span class="d-desc">按平台分组管理全部账号</span>'+
      '</div>'+
    '<div class="stat-row">'+
      '<div class="stat-card"><div class="stat-num">'+ACCOUNTS.length+'</div><div class="stat-lab">全部账号</div></div>'+
      '<div class="stat-card"><div class="stat-num stat-good">'+online+'</div><div class="stat-lab">页面打开中</div></div>'+
      '<div class="stat-card"><div class="stat-num stat-warn">'+limited+'</div><div class="stat-lab">已限额</div></div>'+
      '<div class="stat-card"><div class="stat-num stat-bad">'+offline+'</div><div class="stat-lab">登录态失效</div></div>'+
    '</div>'+(ACCOUNTS.length ? groups
      : '<div class="card">'+emptyHtml(ICON.users,'还没有账号',
          '新增账号后，这里会按平台分组管理全部账号',
          emptyBtn('new-account','新增账号',true,' data-prov="Muse"'))+'</div>')+
  '</div></div></main>';
}

/* ---------------- proxy pool page ---------------- */
function latClass(n){
  if(n.state==='offline'||n.latency==null) return 'off';
  return n.latency<=80?'good':n.latency<=160?'mid':'bad';
}
function nodeRowHtml(n){
  var on = nodeEnabled(n);
  var lc = latClass(n);
  var pct = n.latency==null?0:Math.max(6,Math.min(100,Math.round(100-n.latency/2.6)));
  var bound = boundCount(n.id);
  var src = isSubNode(n) ? sub(n.source) : null;
  var testing = !!state.testingIds[n.id]; /* per-node: a single test lights up only its own row */
  var poolId = src ? n.source : 'manual';
  var isBest = poolAutoSelect(poolId) && bestNodeInPool(poolId) && bestNodeInPool(poolId).id===n.id;
  return '<div class="node-row '+(on?'':'off')+(testing?' testing':'')+(isBest?' best':'')+'" data-node-row="'+n.id+'">'+
    (src ? '<button class="node-check'+(on?' on':'')+'" data-node-toggle="'+n.id+'" '+
        'title="'+(on?'停用这个订阅节点':'启用这个订阅节点')+'" aria-label="'+(on?'停用':'启用')+'「'+esc(n.name)+'」">'+ICON.check+'</button>' : '')+
    '<div class="node-main"><div class="node-name">'+esc(n.name)+
      '<span class="tag web">'+esc(n.proto)+'</span>'+
      /* manual pool only: location (name) + port, so same-host nodes
         (e.g. several local ports) stay distinguishable */
      (!src && n.port!=null && n.port!==''?'<span class="tag port">端口 '+esc(n.port)+'</span>':'')+
      (isLocalNode(n)?'<span class="tag local">本地端口</span>':'')+
      (src?'<span class="tag src">'+esc(src.name)+'</span>':'')+
      (n.source==='manual'?'<span class="tag ext">链接导入</span>':'')+
      (on?'':'<span class="tag off">已停用</span>')+'</div>'+
      /* local port: show where traffic actually exits — the node IP
         resolved through 127.0.0.1, refreshed on each speed test */
      (isLocalNode(n)
        ? '<div class="node-sub">'+esc(n.host)+':'+esc(n.port)+' · '+
          (testing ? '节点 IP 解析中…'
            : n.exitIp ? '<span class="ip-wrap">节点 IP <span class="node-ip">'+esc(n.exitIp)+'</span></span>'+
                (n.exitRegion?' · '+esc(n.exitRegion):'')
            : '节点 IP 待解析，测速后显示')+'</div>'
        : '')+
      '</div>'+
    '<div class="lat-box"><div class="lat-num lat-'+lc+'">'+
      (!on?'已停用':testing?'测速中…':n.latency==null?'超时':n.latency+' <small>ms</small>')+'</div>'+
      '<div class="lat-track"><div class="lat-fill '+lc+'" style="width:'+(!on?0:testing?100:pct)+'%"></div></div></div>'+
    '<div class="node-ops">'+
      '<button class="icon-act" data-node-test="'+n.id+'" title="单独测速" '+((on&&!testing)?'':'disabled style="opacity:.35"')+'>'+ICON.refresh+'</button>'+
      (src ? '' :
        '<button class="icon-act" data-node-edit="'+n.id+'" title="编辑节点">'+ICON.edit+'</button>'+
        '<button class="icon-act danger" data-node-del="'+n.id+'" title="删除节点">'+ICON.trash+'</button>')+
    '</div></div>';
}
function poolCardHtml(pid, title, desc, nodes, extraHead){
  var on = poolAutoSelect(pid);
  return '<div class="card"><div class="card-head"><span class="card-title">'+esc(title)+'</span>'+
    '<span style="font-size:12px;color:var(--text-muted)">'+desc+'</span><span style="flex:1"></span>'+(extraHead||'')+
    '<span class="pool-auto-inline"><span class="pool-auto-title">自动测速选优</span>'+
    '<button class="switch '+(on?'on':'')+'" data-pool-auto="'+pid+'" role="switch" aria-checked="'+on+'" aria-label="'+esc(title)+'自动测速选优"></button></span></div>'+
    (nodes.length ? nodes.map(nodeRowHtml).join('')
      : '<div class="d-desc" style="padding:4px 16px 16px">这个池里还没有节点</div>')+
  '</div>';
}
function poolsHtml(){
  var online = NODES.filter(function(n){return nodeEnabled(n)&&n.state!=='offline'&&n.latency!=null;});
  var avg = online.length?Math.round(online.reduce(function(s,n){return s+n.latency;},0)/online.length):0;
  var boundAcc = ACCOUNTS.filter(function(a){return a.proxy && a.proxy!=='direct';}).length;
  var manualNodes = NODES.filter(function(n){ return !isSubNode(n); });
  var cards = poolCardHtml('manual', MANUAL_POOL.name,
    '手动添加与链接导入的节点，可编辑', manualNodes, '');
  SUBS.forEach(function(sb){
    var list = subNodes(sb.id);
    var onCount = list.filter(nodeEnabled).length;
    cards += poolCardHtml(sb.id, sb.name,
      '订阅 · 节点 '+onCount+'/'+list.length+' 已启用 · 手动更新 · 更新于 '+esc(sb.updated),
      list,
      '<button class="btn btn-sm" data-sub-update="'+sb.id+'">更新订阅</button>'+
      '<button class="icon-act danger" data-sub-del="'+sb.id+'" title="删除订阅">'+ICON.trash+'</button>');
  });
  return '<main class="page"><div class="page-scroll" data-scroll="page"><div class="page-inner'+(enterFlags.view?' enter':'')+'" style="--dir:'+(enterFlags.viewDir||1)+'">'+
    '<div class="page-head"><button class="hdr-btn page-back" data-view="chats" aria-label="返回">'+ICON.back+'</button>'+
      '<span class="page-title">代理池</span><span class="d-desc">每个账号单独绑定节点或整池自动最优，未绑定走直连；订阅节点不可编辑，点左侧圆圈启用 / 停用</span>'+
      '<span class="spacer"></span>'+
      '<button class="btn local-port-btn" id="pool-local-port" title="把本机 Clash 等的本地端口加为节点">'+ICON.plug+'<span>本地端口</span><span class="local-port-addr">127.0.0.1:7890</span></button>'+
      '<button class="btn" id="pool-add-node">添加节点</button>'+
      '<button class="btn btn-primary" id="pool-import">导入订阅</button>'+
      '<button class="btn" id="pool-test-all" '+((state.testingAll||!NODES.length)?'disabled':'')+'>'+
        ICON.refresh.replace('class="ic"','class="ic" style="width:15px;height:15px"')+(state.testingAll?'测速中…':'立即测速')+'</button>'+
      '</div>'+
    '<div class="stat-row">'+
      '<div class="stat-card"><div class="stat-num">'+NODES.length+'</div><div class="stat-lab">节点总数</div></div>'+
      '<div class="stat-card"><div class="stat-num">'+online.length+'</div><div class="stat-lab">可用节点</div></div>'+
      '<div class="stat-card"><div class="stat-num">'+avg+'<span style="font-size:13px;color:var(--text-muted)"> ms</span></div><div class="stat-lab">平均延迟</div></div>'+
      '<div class="stat-card"><div class="stat-num">'+boundAcc+'</div><div class="stat-lab">已绑代理的账号</div></div>'+
    '</div>'+
    (NODES.length ? cards
      : '<div class="card">'+emptyHtml(ICON.globe,'还没有代理节点',
          '导入机场订阅或手动添加节点后，在账号设置里给每个账号单独绑定',
          emptyBtn('import-sub','导入订阅',true)+emptyBtn('add-node','添加节点')+emptyBtn('local-port','本地端口'))+'</div>')+
  '</div></div></main>';
}

/* ---------------- todo / notes: history, sync, markdown ---------------- */
var undoStack = [], redoStack = [], pendingDel = {}, justDone = {}, flashIds = {};
var syncTimer = null, noteHistArmed = false;
function cloneData(o){ return JSON.parse(JSON.stringify(o)); }
function syncBooks(){
  var tb = TODO_BOOKS.filter(function(b){return b.id===state.todoBookId;})[0];
  if(tb){ tb.todos = TODOS; tb.trash = TRASH_TODOS; }
  var nb = NOTE_BOOKS.filter(function(b){return b.id===state.noteBookId;})[0];
  if(nb){ nb.notes = NOTES; nb.trash = TRASH_NOTES; }
}
function dataSnap(){
  syncBooks();
  return {todos:cloneData(TODOS), notes:cloneData(NOTES),
    trashTodos:cloneData(TRASH_TODOS), trashNotes:cloneData(TRASH_NOTES),
    todoBookId:state.todoBookId, noteBookId:state.noteBookId};
}
function findTodo(id){ for(var i=0;i<TODOS.length;i++) if(TODOS[i].id===id) return TODOS[i]; return null; }
function findNote(id){ for(var i=0;i<NOTES.length;i++) if(NOTES[i].id===id) return NOTES[i]; return null; }
function restoreSnap(s){
  if(s.todoBookId) state.todoBookId = s.todoBookId;
  if(s.noteBookId) state.noteBookId = s.noteBookId;
  TODOS = s.todos; NOTES = s.notes; TRASH_TODOS = s.trashTodos; TRASH_NOTES = s.trashNotes;
  syncBooks();
  state.todoEditId = null; state.purgeArm = null;
  if(state.noteId && !findNote(state.noteId)){ state.noteId = null; state.notePreview = false; }
}
function pushHistory(draftRestore){
  undoStack.push({snap:dataSnap(), draftRestore:draftRestore||null});
  if(undoStack.length>50) undoStack.shift();
  redoStack = [];
  state.noteJustCreated = null;
}
function clearPendingTimers(){
  Object.keys(pendingDel).forEach(function(id){
    clearTimeout(pendingDel[id].timer); clearInterval(pendingDel[id].tick);
  });
  pendingDel = {};
  Object.keys(justDone).forEach(function(id){ clearTimeout(justDone[id]); });
  justDone = {};
}
function undoData(){
  if(!undoStack.length) return;
  clearPendingTimers();
  var entry = undoStack.pop();
  redoStack.push({snap:dataSnap(), draftRestore:entry.draftRestore});
  restoreSnap(entry.snap);
  if(entry.draftRestore){
    state.panelTab = 'todo'; if(state.panel) state.panel = 'todo'; state.todoShowTrash = false;
    state.todoDraft = (state.todoDraft.trim() && state.todoDraft!==entry.draftRestore)
      ? entry.draftRestore+'\n'+state.todoDraft : entry.draftRestore;
  }
  syncCycle(); render();
  if(entry.draftRestore){
    var inp = spaceById('todo-input');
    if(inp){ inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }
}
function redoData(){
  if(!redoStack.length) return;
  clearPendingTimers();
  var entry = redoStack.pop();
  undoStack.push({snap:dataSnap(), draftRestore:entry.draftRestore});
  restoreSnap(entry.snap);
  if(entry.draftRestore && state.todoDraft.indexOf(entry.draftRestore)===0)
    state.todoDraft = state.todoDraft.slice(entry.draftRestore.length).replace(/^\n/,'');
  syncCycle(); render();
}
function hubConfigured(){ return !!(SETTINGS.hubUrl && SETTINGS.hubToken); }
function nowTime(){
  var d = new Date(), h = d.getHours(), m = d.getMinutes();
  return (h<10?'0':'')+h+':'+(m<10?'0':'')+m;
}
function syncPillHtml(){
  /* dot only — the state text lives in the tooltip / aria-label */
  var cls, title;
  if(!hubConfigured()){ cls=' off'; title='未连接资源中心，点击去设置'; }
  else if(state.syncState==='syncing'){ cls=' syncing'; title='同步中…正在同步到资源中心'; }
  else { cls=''; title='已同步 '+state.syncTime+'，点击立即同步'; }
  return '<button class="sync-pill'+cls+'" id="sync-pill" title="'+title+'" aria-label="'+title+'">'+
    '<span class="sync-dot"></span></button>';
}
function syncBannerHtml(){
  if(hubConfigured()) return '';
  return '<div class="sync-banner"><span class="sync-dot"></span>'+
    '<span id="sync-banner-text">未连接资源中心'+(state.unsynced?' · 未同步 '+state.unsynced+' 条':'，仅保存在本机')+'</span>'+
    '<button id="sync-goto-set">去设置</button></div>';
}
function updateSyncPill(){
  var pill = spaceById('sync-pill');
  if(pill){
    var tmp = document.createElement('div'); tmp.innerHTML = syncPillHtml();
    pill.className = tmp.firstChild.className;
    pill.title = tmp.firstChild.title;
    pill.setAttribute('aria-label', tmp.firstChild.getAttribute('aria-label'));
  }
  var b = spaceById('sync-banner-text');
  if(b) b.textContent = '未连接资源中心'+(state.unsynced?' · 未同步 '+state.unsynced+' 条':'，仅保存在本机');
}
function syncCycle(){
  adapterSyncCycle(); return;
  if(!hubConfigured()){
    if(state.syncState!=='dirty'){ state.unsynced++; state.syncState='dirty'; }
    updateSyncPill(); return;
  }
  state.syncState = 'syncing'; updateSyncPill();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(function(){
    state.syncState = 'synced'; state.syncTime = nowTime(); state.unsynced = 0;
    updateSyncPill();
  }, 750);
}
/* multi-line paste split: strip list markers / numbering / checkbox glyphs */
function splitPasteLines(raw){
  return raw.split(/\r\n|\r|\n/).map(function(line){
    return line
      .replace(/^\s*[-*•·]\s*\[[ xX✓✔]\]\s*/, '')
      .replace(/^\s*\[[ xX✓✔]\]\s*/, '')
      .replace(/^\s*[☐☑✓✔]\s*/, '')
      .replace(/^\s*[-*•·]\s+/, '')
      .replace(/^\s*\d+\s*[.、)）:：]\s*/, '')
      .replace(/^\s*[（(]\d+[)）]\s*/, '')
      .trim();
  }).filter(Boolean);
}
function mdInline(s){
  var codes = [];
  s = esc(s).replace(/`([^`]+)`/g, function(m, c){
    codes.push(c); return '\u0001'+(codes.length-1)+'\u0001';
  });
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+|mailto:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0001(\d+)\u0001/g, function(m, i){ return '<code>'+codes[+i]+'</code>'; });
  return s;
}
function mdHtml(src){
  var lines = String(src||'').split(/\r?\n/), out = [], i = 0;
  function isBlockStart(l){
    return /^\s*(#{1,6}\s|[-*]\s|\d+[.、]\s|>\s?|```|---+\s*$)/.test(l);
  }
  while(i<lines.length){
    var line = lines[i];
    if(!line.trim()){ i++; continue; }
    if(/^\s*```/.test(line)){
      var buf = []; i++;
      while(i<lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push('<pre><code>'+esc(buf.join('\n'))+'</code></pre>'); continue;
    }
    var h = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if(h){ var lv = Math.min(h[1].length+1, 4);
      out.push('<h'+lv+'>'+mdInline(h[2])+'</h'+lv+'>'); i++; continue; }
    if(/^\s*---+\s*$/.test(line)){ out.push('<hr>'); i++; continue; }
    if(/^\s*>\s?/.test(line)){
      var q = [];
      while(i<lines.length && /^\s*>\s?/.test(lines[i]))
        q.push(lines[i++].replace(/^\s*>\s?/,''));
      out.push('<blockquote>'+mdInline(q.join(' '))+'</blockquote>'); continue;
    }
    if(/^\s*[-*]\s+\[[ xX]\]\s+/.test(line)){
      while(i<lines.length && /^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])){
        var m = lines[i].match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
        var done = m[1].toLowerCase()==='x';
        out.push('<div class="md-task'+(done?' done':'')+'"><span class="box">'+(done?'✓':'')+
          '</span><span class="md-task-txt">'+mdInline(m[2])+'</span></div>');
        i++;
      }
      continue;
    }
    if(/^\s*[-*]\s+/.test(line)){
      var items = [];
      while(i<lines.length && /^\s*[-*]\s+/.test(lines[i]) &&
            !/^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i]))
        items.push('<li>'+mdInline(lines[i++].replace(/^\s*[-*]\s+/,''))+'</li>');
      out.push('<ul>'+items.join('')+'</ul>'); continue;
    }
    if(/^\s*\d+[.、]\s+/.test(line)){
      var oitems = [];
      while(i<lines.length && /^\s*\d+[.、]\s+/.test(lines[i]))
        oitems.push('<li>'+mdInline(lines[i++].replace(/^\s*\d+[.、]\s+/,''))+'</li>');
      out.push('<ol>'+oitems.join('')+'</ol>'); continue;
    }
    var para = [line]; i++;
    while(i<lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++]);
    out.push('<p>'+para.map(mdInline).join('<br>')+'</p>');
  }
  return out.join('');
}
function stripMd(s){
  return String(s||'').replace(/```[\s\S]*?```/g,' ')
    .replace(/[#>*`~\-]/g,' ').replace(/\[[ xX]\]/g,' ')
    .replace(/\s+/g,' ').trim();
}
function historyBtnsHtml(){
  return '<button class="tool-btn js-undo" id="data-undo" title="撤销 (Ctrl+Z)" aria-label="撤销"'+
      (undoStack.length?'':' disabled')+'>'+ICON.undo+'</button>'+
    '<button class="tool-btn js-redo" id="data-redo" title="重做 (Ctrl+Y)" aria-label="重做"'+
      (redoStack.length?'':' disabled')+'>'+ICON.redo+'</button>';
}
function trashToggleHtml(kind, count, on){
  return '<button class="tool-btn'+(on?' on':'')+'" id="'+kind+'-trash-toggle" title="回收站" aria-label="回收站">'+
    ICON.trash+(count?' <span class="tcount">'+count+'</span>':'')+'</button>';
}
function todoRowHtml(t){
  if(pendingDel[t.id]){
    var remain = Math.max(0, 1-(Date.now()-pendingDel[t.id].startedAt)/4000);
    return '<div class="todo-item pending-del" data-todo-row="'+t.id+'">'+
      '<span class="todo-check">'+ICON.x+'</span>'+
      '<div class="todo-txt">'+esc(t.text).replace(/\n/g,'<br>')+'</div>'+
      '<button class="undo-del-btn" data-todo-undo-del="'+t.id+'">撤销</button>'+
      '<span class="pending-line"><i data-pending-fill="'+t.id+
        '" style="transform:scaleX('+remain.toFixed(3)+')"></i></span></div>';
  }
  var doneVisual = t.done || !!justDone[t.id];
  var txt = state.todoEditId===t.id
    ? '<textarea class="todo-edit-input" id="todo-edit" rows="1">'+esc(t.text)+'</textarea>'
    : '<div class="todo-txt" data-todo-text="'+t.id+'" title="双击编辑">'+
        esc(t.text).replace(/\n/g,'<br>')+'</div>';
  return '<div class="todo-item'+(t.done?' done':'')+(justDone[t.id]?' just-done':'')+
      (flashIds[t.id]?' flash':'')+'" data-todo-row="'+t.id+'">'+
    '<button class="todo-check" data-todo-check="'+t.id+'" aria-label="'+
      (t.done?'标记未完成':'标记完成')+'">'+ICON.check+'</button>'+txt+
    (t.source?'<span class="src-mark" title="AI 来源">'+esc(t.source)+'</span>':'')+
    '<span class="todo-ops">'+
      '<button class="todo-op" data-todo-send="'+t.id+'" title="发给当前对话" aria-label="发给当前对话">'+ICON.send+'</button>'+
      '<button class="todo-op" data-todo-edit="'+t.id+'" title="编辑" aria-label="编辑">'+ICON.edit+'</button>'+
      '<button class="todo-op danger" data-todo-del="'+t.id+'" title="删除（进回收站）" aria-label="删除">'+ICON.trash+'</button>'+
    '</span></div>';
}
function trashHeadHtml(kind, count){
  var armed = state.purgeArm===kind+':all';
  return '<div class="todo-sec-head"><span>回收站</span><span class="todo-sec-count">'+count+'</span>'+
    (count?'<button class="todo-sec-clear" data-trash-clear="'+kind+'">'+
      (armed?'再次点击清空':'清空回收站')+'</button>':'')+'</div>';
}
function trashRowHtml(kind, id, text, deletedAt){
  var armed = state.purgeArm===kind+':'+id;
  return '<div class="trash-row"><div class="trash-main">'+
    '<div class="trash-txt">'+esc(text)+'</div>'+
    '<div class="trash-time">删除于 '+esc(deletedAt||'')+'</div></div>'+
    '<span class="trash-ops">'+
      '<button class="mini-btn" data-trash-restore="'+kind+':'+id+'">恢复</button>'+
      '<button class="mini-btn danger'+(armed?' armed':'')+'" data-trash-purge="'+kind+':'+id+'">'+
        (armed?'再次点击永久删除':'永久删除')+'</button>'+
    '</span></div>';
}

/* ---------------- left-column panels: todo/notes, downloads ---------------- */
/* note bottom bar, shared by preview and edit so both adapt the
   same way to the panel width (see .note-bar container rules) */
function noteBarHtml(nt, preview){
  return '<div class="panel-bar note-bar"><button class="btn btn-sm" id="note-back" aria-label="全部笔记">'+
    ICON.back.replace('class="ic"','class="ic" style="width:13px;height:13px"')+
    '<span class="nb-l">全部笔记</span><span class="nb-s">笔记</span></button>'+
    '<span class="note-saved" id="note-saved" title="已自动保存">'+nt.body.length+' 字</span>'+
    '<button class="btn btn-sm" id="note-pin" aria-label="'+(nt.pinned?'取消置顶':'置顶')+
      '" title="'+(nt.pinned?'取消置顶':'置顶')+'">'+(nt.pinned?'★':'☆')+'</button>'+
    '<button class="btn btn-sm" id="note-send" aria-label="发给当前对话" title="发给当前对话">'+
      ICON.send+'<span class="nb-l">发给当前对话</span><span class="nb-s">发送</span></button>'+
    '<button class="btn btn-sm" id="note-preview-toggle" aria-label="'+(preview?'编辑':'预览')+
      '" title="'+(preview?'编辑模式':'Markdown 预览')+'">'+
      (preview?ICON.edit:ICON.eye)+
      '<span class="nb-l">'+(preview?'编辑':'预览')+'</span>'+
      '<span class="nb-s">'+(preview?'编辑':'预览')+'</span></button>'+
    '<button class="icon-act danger" id="note-del" aria-label="删除（进回收站）" title="删除（进回收站）">'+
      ICON.trash+'</button></div>';
}
function todoPanelHtml(){
  var doneList = TODOS.filter(function(t){ return t.done; });
  var activeList = TODOS.filter(function(t){ return !t.done; });
  var body;
  /* 待办与笔记都跟随当前会话，顶部不放本子切换行 */
  if(state.panelTab==='notes'){
    var tools = '<div class="panel-tools">'+
      '<button class="tool-btn" id="note-new" title="新建笔记" aria-label="新建笔记">'+ICON.plus+'</button>'+
      historyBtnsHtml()+
      trashToggleHtml('note', TRASH_NOTES.length, state.noteShowTrash)+
      syncPillHtml()+'</div>';
    if(state.noteShowTrash){
      body = tools+'<div class="todo-list" data-scroll="panel-note-trash">'+
        trashHeadHtml('note', TRASH_NOTES.length)+
        (TRASH_NOTES.length
          ? TRASH_NOTES.map(function(n){
              return trashRowHtml('note', n.id, n.title||'无标题', n.deletedAt);
            }).join('')
          : emptyHtml(ICON.trash,'回收站是空的','删除的笔记会先放这里，可恢复或永久删除',
              emptyBtn('trash-back-note','返回笔记',true)))+'</div>';
    } else if(state.noteId){
      var nt = findNote(state.noteId);
      if(!nt){
        body = tools+'<div class="empty">笔记不存在</div>';
      } else if(state.notePreview){
        body = tools+
          '<div class="note-md" data-scroll="panel-note-preview"><h1>'+esc(nt.title||'无标题')+'</h1>'+
            (nt.body.trim() ? mdHtml(nt.body) : '<p style="color:var(--text-muted)">（暂无正文）</p>')+'</div>'+
          noteBarHtml(nt, true);
      } else {
        body = tools+
          '<div class="note-editor">'+
            '<input class="note-t" id="note-title" type="text" placeholder="标题" value="'+esc(nt.title)+'">'+
            '<textarea id="note-body" placeholder="写点什么…支持 Markdown，点「预览」看效果">'+esc(nt.body)+'</textarea></div>'+
          noteBarHtml(nt, false);
      }
    } else {
      var sorted = NOTES.slice().sort(function(a,b){
        return (b.pinned?1:0)-(a.pinned?1:0);
      });
      body = tools+'<div class="todo-list" data-scroll="panel-notes" style="padding:6px 8px 10px">'+
        (sorted.length ? sorted.map(function(n){
          return '<button class="note-item" data-note-open="'+n.id+'">'+
            '<div class="note-title">'+(n.pinned?'<span class="note-pin">★</span>':'')+
              esc(n.title||'无标题')+'</div>'+
            '<div class="note-preview">'+esc(stripMd(n.body))+'</div>'+
            '<div class="note-time">'+esc(n.time)+(n.source?' · '+esc(n.source):'')+'</div></button>';
        }).join('')
        : emptyHtml(ICON.note,'暂无笔记','写下想法、备忘或提示词，支持 Markdown 预览',
            '<button class="btn btn-sm btn-primary" id="note-new-empty">新建第一篇笔记</button>'))+
        '</div>';
    }
  } else {
    var ttools = '<div class="panel-tools">'+historyBtnsHtml()+
      trashToggleHtml('todo', TRASH_TODOS.length, state.todoShowTrash)+
      syncPillHtml()+'</div>';
    if(state.todoShowTrash){
      body = ttools+'<div class="todo-list" data-scroll="panel-todo-trash">'+
        trashHeadHtml('todo', TRASH_TODOS.length)+
        (TRASH_TODOS.length
          ? TRASH_TODOS.map(function(t){
              return trashRowHtml('todo', t.id, t.text, t.deletedAt);
            }).join('')
          : emptyHtml(ICON.trash,'回收站是空的','删除的待办会先放这里，可恢复或永久删除',
              emptyBtn('trash-back-todo','返回待办',true)))+'</div>';
    } else {
      var composer = '<div class="todo-composer">'+
        '<button class="todo-plus'+(state.todoDraft.trim()?' ready':'')+'" id="todo-add-btn" '+
          'title="添加待办" aria-label="添加待办">'+ICON.plus+'</button>'+
        '<textarea id="todo-input" rows="1" autocomplete="off" '+
          'title="粘贴多行清单会自动拆成多条" aria-label="添加待办">'+esc(state.todoDraft)+'</textarea></div>';
      var list;
      if(!TODOS.length){
        list = emptyHtml(ICON.todo,'暂无待办','在上方输入框添加，Enter 确认；粘贴多行清单会自动拆成多条',
          emptyBtn('todo-focus','添加待办',true));
      } else {
        list = '';
        if(activeList.length)
          list += activeList.map(todoRowHtml).join('');
        else
          list += '<div class="empty-state" style="padding:20px"><div class="empty-ic">✓</div>'+
            '<div class="empty-t">全部完成</div>'+
            '<div class="empty-s">已完成的在下方，可清除进回收站</div></div>';
        if(doneList.length){
          list += '<div class="todo-sec-head">'+
            '<button class="todo-sec-toggle" id="todo-done-toggle" aria-expanded="'+state.todoShowDone+'">'+
            '<span class="todo-sec-chev'+(state.todoShowDone?' open':'')+'">'+ICON.chevR+'</span>'+
            '<span>已完成</span><span class="todo-sec-count">'+doneList.length+'</span></button>'+
            '<button class="todo-sec-clear" data-todo-clear-done="1">清除已完成</button></div>';
          if(state.todoShowDone) list += doneList.map(todoRowHtml).join('');
        }
      }
      body = ttools+composer+
        '<div class="todo-list" data-scroll="panel-todo">'+list+'</div>';
    }
  }
  /* todo and notes are separate buttons/panels now: no tab switcher,
     each panel shows only its own content. The legacy float window
     (backend command kept, no longer the main path) keeps tabs. */
  var floatTabs = FLOAT_MODE
    ? '<div class="panel-top"><div class="panel-tabs" role="tablist">'+
      '<button data-panel-tab="notes" role="tab" class="'+(state.panelTab==='notes'?'on':'')+'">笔记</button>'+
      '<button data-panel-tab="todo" role="tab" class="'+(state.panelTab==='todo'?'on':'')+'">待办</button>'+
      '</div>'+syncPillHtml()+'</div>'
    : '';
  return '<div class="pop-panel open" id="todo-panel">'+
    floatTabs+syncBannerHtml()+body+'</div>';
}
function dlPanelHtml(){
  var items = DOWNLOADS.map(function(d){
    var ext = (d.name.split('.').pop()||'').toUpperCase().slice(0,4);
    var sub = d.state==='done' ? d.size+' · 已完成'+(d.from?' · 来自 '+d.from:'')
      : d.state==='failed' ? '下载失败'+(d.from?' · 来自 '+d.from:'')
      : (d.totalBytes ? d.size+' · '+d.pct+'% · 下载中'
                      : '已下载 '+(d.receivedText||'0 B')+' · 下载中')
        +(d.from?' · 来自 '+d.from:'');
    var ops = '';
    if(d.state==='done') ops = '<button class="icon-act" data-dl-open="'+d.id+'" title="打开文件">'+ICON.folder+'</button>';
    ops += '<button class="icon-act danger" data-dl-del="'+d.id+'" title="删除记录">'+ICON.x+'</button>';
    return '<div class="dl-item"><span class="dl-ic">'+esc(ext)+'</span>'+
      '<div class="dl-main"><div class="dl-name">'+esc(d.name)+'</div>'+
      '<div class="dl-sub" data-dl-sub="'+d.id+'">'+esc(sub)+'</div>'+
      (d.state==='downloading'
        ? '<div class="dl-track"><div class="dl-fill'+(d.totalBytes?'':' dl-indet')+'" data-dl-bar="'+d.id+'" style="width:'+(d.totalBytes?d.pct:40)+'%"></div></div>' : '')+
      '</div><div class="dl-ops">'+ops+'</div></div>';
  }).join('');
  var doneCount = DOWNLOADS.filter(function(d){return d.state==='done';}).length;
  return '<div class="pop-panel open" id="dl-panel">'+
    '<div class="dl-list" data-scroll="dl-list">'+(items||emptyHtml(ICON.download,'暂无下载',
      '账号页面里下载的文件会出现在这里',
      emptyBtn('dl-folder','打开下载目录',true)))+'</div>'+
    '<div class="panel-bar">'+(DOWNLOADS.length?
      '<button class="btn btn-sm" id="dl-folder">'+ICON.folder+'打开下载目录</button>':'')+
      '<span style="flex:1"></span>'+
      (doneCount?'<button class="btn btn-sm" id="dl-clear">清除已完成（'+doneCount+'）</button>':'')+
    '</div></div>';
}
/* ---------------- 日志（diagnostics.log 尾部，只读） ---------------- */
var LOG_LINES = [], LOG_PATH = '', LOG_ERROR = '', logFilter = 'all', logLoading = false, logScrollBottom = false;
function loadLogs(){
  if(logLoading) return;
  logLoading = true;
  var done = function(path, lines){
    logLoading = false; LOG_ERROR = ''; LOG_PATH = path || ''; LOG_LINES = lines || [];
    logScrollBottom = true;
    if(FLOAT_KIND==='logs' || state.panel==='logs') render();
  };
  if(IS_TAURI){
    invoke('read_diagnostic_log_tail', {lines:300}).then(function(r){
      done(r && r.path, r && r.lines);
    }).catch(function(e){ logLoading = false; LOG_ERROR = '读取日志失败：'+e; if(FLOAT_KIND==='logs' || state.panel==='logs') render(); toast(LOG_ERROR); });
  } else {
    done('%APPDATA%\\com.ldjx.accountmanager\\diagnostics.log', [
      '[2026-12-28 17:30:01.120] [INFO] [app] Stack 启动（预览示例）',
      '[2026-12-28 17:30:04.512] [INFO] [tracker] tracker activity-panel cards=3 running=true pending=true',
      '[2026-12-28 17:30:05.031] [INFO] [tracker] tracker evidence busy=true work=working hits=2 netDone=false',
      '[2026-12-28 17:30:09.884] [INFO] [tracker] tracker paste files=1',
      '[2026-12-28 17:30:09.901] [INFO] [tracker] tracker paste-handled prevented=true',
      '[2026-12-28 17:30:12.440] [INFO] [app] 预览为示例行，真机显示 diagnostics.log 最近 300 行'
    ]);
  }
}
function scrollLogsBottom(){
  if(!logScrollBottom) return;
  var el = spaceById('log-list');
  if(el){ el.scrollTop = el.scrollHeight; logScrollBottom = false; }
}
function logPanelHtml(){
  var lines = LOG_LINES.filter(function(l){
    return logFilter!=='tracker' || l.indexOf('tracker')>=0;
  });
  var items = lines.map(function(l){
    return '<div class="log-line'+(l.indexOf('tracker')>=0?' log-tracker':'')+'">'+esc(l)+'</div>';
  }).join('');
  return '<div class="pop-panel open" id="logs-panel">'+
    '<div class="log-bar">'+
      '<button class="log-chip'+(logFilter==='all'?' on':'')+'" data-log-filter="all">全部</button>'+
      '<button class="log-chip'+(logFilter==='tracker'?' on':'')+'" data-log-filter="tracker">tracker</button>'+
      '<span style="flex:1"></span>'+
      '<button class="btn btn-sm" id="log-refresh">刷新</button>'+
      '<button class="btn btn-sm" id="log-copy">复制</button>'+
      '<button class="btn btn-sm" id="log-reveal">打开文件位置</button>'+
    '</div>'+
    '<div class="log-list" id="log-list" data-scroll="logs">'+
      (items || '<div class="log-empty">'+esc(LOG_ERROR || (logLoading ? '读取中…' : '暂无日志行'))+'</div>')+'</div>'+
    (LOG_PATH ? '<div class="log-path" title="'+esc(LOG_PATH)+'">'+esc(LOG_PATH)+'</div>' : '')+
  '</div>';
}
function plusMenuHtml(){
  return '<div class="plus-menu '+(state.plus?'open':'')+(enterFlags.plus?' enter':'')+'" id="plus-menu">'+
    '<button class="plus-item" data-plus="group"><span class="avatar" style="background:var(--g-ctl);color:var(--g-ink)">群</span>发起多 AI 群聊</button>'+
    '<div class="plus-div"></div>'+
    PROVIDERS.slice(2,8).concat(PROVIDERS.filter(function(p){ return p.custom; })).map(function(p){
      return '<button class="plus-item" data-plus="'+p.id+'"><span class="avatar'+provTileCls(p)+'" style="background:'+p.color+'">'+provIcon(p)+'</span>新增 '+p.label+' 账号</button>';
    }).join('')+
    '<div class="plus-div"></div>'+
    '<button class="plus-item" data-plus="ext"><span class="avatar" style="background:#6366f1">{ }</span>新增 API / CLI 账号</button>'+
    '<button class="plus-item" data-plus="custom"><span class="avatar" style="background:#64748b">+</span>添加自定义 AI 站点</button>'+
    '<button class="plus-item" data-plus="node"><span class="avatar" style="background:#334155">代</span>添加代理节点</button>'+
    '<button class="plus-item" data-plus="import"><span class="avatar" style="background:#2563eb">订</span>导入代理订阅</button>'+
  '</div>';
}

/* ---------------- settings (mirrors diehao-slim main.ts) ---------------- */
var SET_CATS = [
  ['general','常规',ICON.gear],['appearance','外观',ICON.palette],
  ['automation','智能与会话',ICON.heart],['notifications','消息提醒',ICON.bell],
  ['network','网络与诊断',ICON.globe],
  ['backup','备份迁移',ICON.shield],['downloads','下载',ICON.download],
  ['keys','快捷键',ICON.key],['about','关于',ICON.info]
];
function sRow(label, desc, control, cls){
  return {label:label, desc:desc||'', html:
    '<div class="set-row'+(cls?' '+cls:'')+'"><div class="set-main"><div class="set-label">'+label+'</div>'+
    (desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+control+'</div>'};
}
/* native boolean: square checkbox on the right, whole row toggles */
function sSwitch(key, label, desc){
  return sRow(label, desc,
    '<button type="button" class="set-check '+(SETTINGS[key]?'on':'')+'" data-switch="'+key+
    '" role="checkbox" aria-checked="'+(!!SETTINGS[key])+'" aria-label="'+esc(label)+'">'+ICON.check+'</button>',
    'has-check');
}
var DD_OPTS = {};
function ddBtnHtml(attrs, label, extraCls){
  return '<button type="button" class="dd-btn '+(extraCls||'')+'" '+attrs+
    ' aria-haspopup="listbox" aria-expanded="false">'+
    '<span class="dd-val">'+esc(label)+'</span>'+
    '<span class="dd-chev">'+ICON.chevD+'</span></button>';
}
function sSelect(key, label, desc, opts){
  DD_OPTS[key] = opts;
  var cur = opts.filter(function(o){ return String(o[0])===String(SETTINGS[key]); })[0] || opts[0];
  return sRow(label, desc,
    ddBtnHtml('data-dd-key="'+key+'" data-dd-val="'+esc(cur[0])+'"', cur[1]));
}
function sSeg(key, label, desc, opts){
  return sRow(label, desc, segHtml(key, opts, SETTINGS[key]), 'seg-row');
}
function sText(key, label, desc, ph, type){
  var html = '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">'+label+'</div>'+
    (desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+
    '<input class="f-input" data-set-input="'+key+'" type="'+(type||'text')+'" placeholder="'+esc(ph||'')+
    '" value="'+esc(SETTINGS[key]||'')+'" autocomplete="off" spellcheck="false"></div>';
  return {label:label, desc:desc||'', html:html};
}
function sNumberPreset(key, label, desc, presets, min, max){
  var html = '<div class="set-row set-row-stack">'+
    '<div style="display:flex;align-items:center;gap:12px"><div class="set-main">'+
    '<div class="set-label">'+label+'</div>'+(desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+
    '<input class="f-input set-num" data-set-input="'+key+'" type="number" min="'+min+'" max="'+max+
    '" value="'+esc(SETTINGS[key])+'"></div>'+
    '<div class="chip-wrap" style="margin:0">'+presets.map(function(p){
      return '<button class="preset-chip '+(String(SETTINGS[key])===String(p[1])?'on':'')+
        '" data-preset-for="'+key+'" data-preset-val="'+p[1]+'">'+p[0]+'</button>';
    }).join('')+'</div></div>';
  return {label:label, desc:desc||'', html:html};
}
function sSlider(key, label, desc, min, max, step, unit){
  var pct = Math.round((SETTINGS[key]-min)/(max-min)*100);
  var ends = key==='soundVolume'
    ? '<span class="range-end">'+ICON.volLow+'</span><span class="range-end">'+ICON.volHigh+'</span>'
    : '<span class="range-end-txt">'+min+unit+'</span><span class="range-end-txt">'+max+unit+'</span>';
  var html = '<div class="set-row set-row-stack">'+
    '<div style="display:flex;align-items:center;gap:12px"><div class="set-main">'+
    '<div class="set-label">'+label+'</div>'+(desc?'<div class="set-desc">'+desc+'</div>':'')+'</div>'+
    '<span class="set-val" data-range-val="'+key+'">'+esc(SETTINGS[key])+unit+'</span></div>'+
    '<div class="range-box"><input class="set-range" data-set-range="'+key+'" data-range-unit="'+unit+
    '" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(SETTINGS[key])+
    '" style="--p:'+pct+'%" aria-label="'+esc(label)+'">'+
    '<div class="range-scale">'+ends+'</div></div></div>';
  return {label:label, desc:desc||'', html:html};
}
function sCustom(label, desc, html){ return {label:label, desc:desc||'', html:html}; }
function sGroup(title, desc){
  return {label:title, desc:desc||'', group:true, groupTitle:title, groupDesc:desc||''};
}
/* closes the current group; following rows stand alone again */
function sGroupEnd(){ return {label:'', desc:'', group:true, groupEnd:true}; }

function settingsItems(){
  var items = {general:[],appearance:[],automation:[],notifications:[],
    network:[],backup:[],downloads:[],keys:[],about:[]};

  /* 常规 */
  items.general.push(sSelect('language','界面语言','',[['zh','简体中文'],['en','English']]));
  items.general.push(sSeg('sort','消息列表排序','保持手动拖拽排定的顺序，不随新消息跳动；置顶会话始终优先',
    [['manual','固定顺序'],['recent','新消息置前']]));
  items.general.push(sGroup('翻译','右键翻译时使用的引擎与目标语言。'));
  items.general.push(sSelect('translationEngine','翻译引擎','',
    [['free','免费翻译（免配置）'],['brain','本机内置大脑 / API']]));
  var langs = [['zh','简体中文 (zh-CN)'],['en','English (en)'],['ja','日本語 (ja)'],['ko','한국어 (ko)'],['es','Español (es)']];
  items.general.push(sSelect('translationLang','接收消息默认译为','',langs));
  items.general.push(sSelect('translationSecondary','已是默认语言时互译为（含输入框）','',
    [langs[1],langs[0],langs[2],langs[3],langs[4]]));
  items.general.push(sGroupEnd());
  items.general.push(sGroup('模板','常用提示词模板，在对话里一键插入。'));
  items.general.push(sCustom('消息模板','',
    '<div class="set-row"><div class="set-main"><div class="set-label">消息模板</div>'+
    '<div class="set-desc">共 '+TEMPLATES.length+' 条，可用到当前对话</div></div>'+
    '<button class="btn btn-sm" id="template-open">管理模板</button></div>'));
  items.general.push(sGroupEnd());
  items.general.push(sSwitch('tray','关闭主窗口时最小化到系统托盘',''));
  items.general.push(sSwitch('preventSleep','防止电脑休眠（运行期间保持系统唤醒）',''));
  items.general.push(sCustom('全局呼出 / 隐藏快捷键',
    '在任意应用中按下快捷键即可显示或隐藏主窗口；托盘菜单可完全退出。'+
    (SETTINGS.globalShortcut?'当前已生效':'当前已禁用'),
    '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">全局呼出 / 隐藏快捷键</div></div>'+
    '<input class="f-input" data-set-input="globalShortcut" type="text" maxlength="80" '+
    'placeholder="CommandOrControl+Shift+M（留空禁用）" value="'+esc(SETTINGS.globalShortcut)+'">'+
    '<div class="chip-wrap" style="margin:0">'+
    [['默认','CommandOrControl+Shift+M'],['Alt+Space','Alt+Space'],
     ['Cmd/Ctrl+Alt+A','CommandOrControl+Alt+A'],['禁用','']].map(function(p){
      return '<button class="preset-chip '+(SETTINGS.globalShortcut===p[1]?'on':'')+
        '" data-preset-for="globalShortcut" data-preset-val="'+esc(p[1])+'">'+p[0]+'</button>';
    }).join('')+'</div></div>'));

  /* 外观 */
  items.appearance.push(sSeg('density','界面密度','',[['cozy','舒适'],['compact','紧凑']]));
  items.appearance.push(sSlider('uiZoom','界面缩放','常用档位 80% / 90% / 100% / 110% / 125%',70,150,5,'%'));
  items.appearance.push(sSlider('glassBlur','毛玻璃模糊强度','',0,60,2,'px'));
  items.appearance.push(sSwitch('reduceMotion','减少动态效果','关闭滑动与淡入过渡动画'));
  items.appearance.push(sSwitch('perfMode','性能模式','多开会话窗口时关闭毛玻璃与环境光晕以节省 GPU'));
  items.appearance.push(sGroup('左栏平台','关掉的平台不在左侧栏显示，会话与账号本身不受影响；「全部 / 在线」常驻。左栏底部「+」可添加平台，右键平台图标可编辑或隐藏，不用进设置。'));
  PROVIDERS.slice(1).forEach(function(p){
    var on = !SETTINGS.railPlatforms || SETTINGS.railPlatforms[p.id]!==false;
    var tile = p.id==='group'
      ? '<span class="rail-toggle-ic" style="background:var(--g-ctl);color:var(--g-ink)">'+ICON.users+'</span>'
      : '<span class="rail-toggle-ic'+provTileCls(p)+'" style="background:'+p.color+'">'+provIcon(p)+'</span>';
    items.appearance.push(sCustom('左栏显示 '+p.label,'',
      '<div class="set-row rail-toggle-row'+(on?'':' off')+'" data-rail-row="'+p.id+'">'+tile+
      '<div class="set-main"><div class="set-label">'+esc(p.label)+'</div></div>'+
      '<span class="rail-toggle-state">'+(on?'左栏显示':'已隐藏')+'</span>'+
      '<button type="button" class="set-check '+(on?'on':'')+'" data-rail-toggle="'+p.id+
      '" role="checkbox" aria-checked="'+on+'" aria-label="左栏显示'+esc(p.label)+'">'+ICON.check+'</button></div>'));
  });
  items.appearance.push(sGroupEnd());

  /* 智能与会话 */
  items.automation.push(sSwitch('autoApprove','网页版自动审批（在线会话）',
    '开启后网页版普通审批卡自动允许；删除 / Shell / 支付 / 密码等危险操作不自动点，弹通知等你确认'));
  items.automation.push(sNumberPreset('syncIntervalMin','后台额度检测间隔（分钟）',
    '在线会话的额度检测受此间隔限制；0 则仅手动刷新',
    [['5 分钟',5],['15 分钟',15],['30 分钟',30],['仅手动',0]],0,1440));
  /* 浏览器桥接入口已按用户要求删除（后端配置保留不丢） */
  items.automation.push(sGroup('电脑操控','允许 AI 操作本机电脑（点击、输入、打开应用）。'));
  items.automation.push(sSwitch('computerControl','启用电脑操控',''));
  items.automation.push(sSwitch('computerApprove','危险操作需我确认','删除文件、运行命令、支付等先弹确认'));
  items.automation.push(sGroup('站点适配','各站点回复完成、限额等状态的识别规则。'));
  items.automation.push(sSwitch('siteAdapt','启用站点适配规则','关闭后只按通用规则判断回复状态'));
  items.automation.push(sCustom('站点适配规则','',
    '<div class="set-row"><div class="set-main"><div class="set-label">站点适配规则</div>'+
    '<div class="set-desc">共 '+SITE_RULES.length+' 条，按站点分别启用</div></div>'+
    '<button class="btn btn-sm" id="site-open">管理规则</button></div>'));
  items.automation.push(sGroupEnd());
  items.automation.push(sSwitch('autoRefresh','切入时自动刷新','闲置超过 5 分钟再切入原地刷新一次；生成中或有草稿时不刷'));

  /* 消息提醒 */
  items.notifications.push(sGroup('消息提醒与提示音'));
  items.notifications.push(sSwitch('replyNotify','AI 回复时弹出系统通知',''));
  items.notifications.push(sCustom('测试通知','',
    '<div class="set-row"><div class="set-main"><div class="set-label">测试通知</div>'+
    '<div class="set-desc">确认系统通知权限与样式</div></div>'+
    '<button class="btn btn-sm" id="test-notify">测试通知</button></div>'));
  items.notifications.push(sSwitch('replySound','AI 回复时播放提示音',''));
  items.notifications.push(sSlider('soundVolume','提示音音量','',10,100,5,'%'));
  var soundPresets = [['crystal','清脆琉璃'],['pop','轻快气泡'],['marimba','温暖木琴'],['piano','柔和钢琴']];
  items.notifications.push(sCustom('内置音效','内置 4 套通知音效，也可上传自定义音频（2MB 以内）',
    '<div class="set-row set-row-stack set-row-sound">'+
    '<div class="set-main"><div class="set-label">内置音效</div>'+
    '<div class="set-desc">当前：'+(SETTINGS.customSound?('自定义 · '+esc(SETTINGS.customSound))
      :('内置 · '+soundPresets.filter(function(p){return p[0]===SETTINGS.soundPreset;})[0][1]))+'</div></div>'+
    '<div class="chip-wrap set-action-row">'+soundPresets.map(function(p){
      return '<button class="preset-chip '+(!SETTINGS.customSound&&SETTINGS.soundPreset===p[0]?'on':'')+
        '" data-sound-preset="'+p[0]+'">'+p[1]+'</button>';
    }).join('')+'</div>'+
    '<div class="set-action-row">'+
    '<button class="btn btn-sm" id="sound-preview">试听</button>'+
    '<button class="btn btn-sm" id="sound-pick">选择音频</button>'+
    '<input class="hidden-file-input" type="file" id="sound-file" accept="audio/*" tabindex="-1" aria-hidden="true">'+
    (SETTINGS.customSound?'<button class="btn btn-sm" id="sound-clear">恢复默认</button>':'')+
    '</div></div>'));
  items.notifications.push(sSwitch('notifyBgOnly','仅窗口后台或非当前会话时提醒',
    '正在看的会话收到回复时不打扰'));
  items.notifications.push(sSwitch('feishuNotify','飞书通知（回复完成 / 需手动审批时发到飞书群）',''));
  items.notifications.push(sCustom('飞书群机器人 Webhook','在飞书群添加「自定义机器人」后复制 Webhook 填到这里',
    '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">飞书群机器人 Webhook</div>'+
    '<div class="set-desc">仅支持 open.feishu.cn 地址；与系统通知同抑制逻辑。</div></div>'+
    '<input class="f-input" data-set-input="feishuWebhook" type="'+(state.showFeishu?'text':'password')+
    '" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/…" value="'+esc(SETTINGS.feishuWebhook)+'" autocomplete="off" spellcheck="false">'+
    '<div class="set-action-row"><button class="btn btn-sm" id="feishu-show">'+(state.showFeishu?'隐藏':'查看')+'</button>'+
    '<button class="btn btn-sm" id="feishu-test">测试飞书</button></div></div>'));

  /* 网络与诊断 */
  items.network.push(sGroup('全局前置代理','所有账号先经这一跳再走各自绑定的节点（二级中转，免开本机系统代理）；账号专属前置优先于它。'));
  items.network.push(sSwitch('relayEnable','启用全局前置',''));
  items.network.push(sText('relayUrl','前置节点地址','手填节点链接，本地端口如 socks5://127.0.0.1:7890','socks5://127.0.0.1:7890 或 vless://…'));
  items.network.push(sGroupEnd());
  items.network.push(sGroup('资源中心待办/笔记同步'));
  items.network.push(sText('hubUrl','资源中心地址','待办本与笔记本数据源在资源中心','https://hub.example.com'));
  items.network.push(sCustom('身份令牌（需在资源中心开启笔记权限）',
    '填 muse-main 等原身份令牌；令牌加密存本机，不进导出包。地址与令牌同时清空可停用同步',
    '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">身份令牌（需在资源中心开启笔记权限）</div>'+
    '<div class="set-desc">填 muse-main 这类原身份令牌即可；令牌加密存本机，不进导出包。地址与令牌同时清空可停用同步，本地待办/笔记保留。</div></div>'+
    '<input class="f-input" data-set-input="hubToken" type="'+(state.showHub?'text':'password')+
    '" placeholder="填 muse-main 等原身份令牌" value="'+esc(SETTINGS.hubToken)+'" autocomplete="off" spellcheck="false">'+
    '<div class="set-action-row">'+
    '<button class="btn btn-sm" id="hub-show">'+(state.showHub?'隐藏':'查看')+'</button>'+
    '<button class="btn btn-sm" id="hub-test">测试连接</button>'+
    '<button class="btn btn-sm btn-primary" id="hub-save">保存并同步</button></div></div>'));
  items.network.push(sGroup('本地收集脱敏日志'));
  items.network.push(sCustom('脱敏日志','已自动剥离 Cookie、Token、密钥、邮箱、手机号与本机用户名，决不会自动上传',
    '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">本地收集脱敏日志</div>'+
    '<div class="set-desc">遇到闪退、掉线或报错时可手动收集；已自动剥离敏感信息，决不会自动上传。</div></div>'+
    '<input class="f-input" data-set-input="diagSummary" type="text" maxlength="300" '+
    'placeholder="补充遇到的问题简述（选填，例如：切号闪退 / 群聊报 TLS 错误）" value="'+esc(SETTINGS.diagSummary)+'">'+
    '<div class="set-action-row">'+
    '<button class="btn btn-sm" id="diag-preview">预览脱敏日志</button>'+
    '<button class="btn btn-sm" id="diag-export">导出本地日志</button>'+
    (state.diagReportId?'<button class="btn btn-sm" id="diag-copy">复制工单号</button>':'')+'</div>'+
    (state.diagPreview?'<pre class="diag-pre">'+esc(state.diagPreview)+'</pre>':'')+
    '</div>'));

  /* 备份迁移 */
  items.backup.push(sCustom('导出 .maam 备份','账号、代理与设置打包成一个 .maam 文件，自己保管',
    '<div class="set-row"><div class="set-main"><div class="set-label">导出 .maam 备份</div>'+
    '<div class="set-desc">账号、代理与设置打包成一个 .maam 文件，自己保管</div></div>'+
    '<button class="btn btn-sm" id="backup-export">导出</button></div>'));
  items.backup.push(sCustom('导入 .maam 备份','从 .maam 文件恢复账号、代理与设置',
    '<div class="set-row"><div class="set-main"><div class="set-label">导入 .maam 备份</div>'+
    '<div class="set-desc">从 .maam 文件恢复账号、代理与设置</div></div>'+
    '<button class="btn btn-sm" id="backup-import">选择文件</button>'+
    '<input class="hidden-file-input" type="file" id="backup-file" accept=".maam" tabindex="-1" aria-hidden="true"></div>'));

  /* 下载 */
  items.downloads.push(sCustom('文件下载位置','',
    '<div class="set-row set-row-stack">'+
    '<div class="set-main"><div class="set-label">文件下载位置</div></div>'+
    '<input class="f-input" data-set-input="downloadDir" type="text" value="'+esc(SETTINGS.downloadDir)+'">'+
    '<div class="set-action-row"><button class="btn btn-sm" id="dl-dir-pick">选择文件夹</button>'+
    '<button class="btn btn-sm" id="dl-dir-reset">恢复默认</button></div></div>'));
  items.downloads.push(sCustom('下载记录','查看下载中与已完成的文件',
    '<div class="set-row"><div class="set-main"><div class="set-label">下载记录</div>'+
    '<div class="set-desc">共 '+DOWNLOADS.length+' 项</div></div>'+
    '<button class="btn btn-sm" id="dl-open-panel">查看</button></div>'));

  /* 快捷键: one joined white group, no header (the pane title says it) */
  items.keys.push(sGroup('',''));
  [['命令面板','Ctrl + K'],['发送消息','Enter'],['换行','Shift + Enter'],
   ['关闭弹窗 / 面板','Esc'],['左侧筛选（全部 / 在线 / 平台）','Ctrl + 1 – 9'],
   ['关闭在线会话（在线列表）','鼠标中键点行 / 点 ×'],
   ['新建账号','Ctrl + N'],
   ['打开待办','Ctrl + T'],['刷新当前网页','Ctrl + R'],
   ['全局呼出 / 隐藏', SETTINGS.globalShortcut||'已禁用']].forEach(function(r){
    items.keys.push(sCustom(r[0],'',
      '<div class="kbd-row"><span>'+r[0]+'</span><kbd class="key">'+esc(r[1])+'</kbd></div>'));
  });
  items.keys.push(sGroupEnd());

  /* 关于 */
  items.about.push(sRow('Stack','多账号隔离会话 · 本地优先','<span class="set-val" id="about-version">—</span> '+
    '<button class="btn btn-sm" id="check-update">检查更新</button>'));

  return items;
}
function settingsPaneHtml(){
  var all = settingsItems();
  var q = (state.setQuery||'').trim().toLowerCase();
  /* iOS inset-grouped: small header outside the group, joined white
     rows with hairline separators, explanation as a footnote below.
     A row outside any group is a one-row group, and its explanation
     likewise moves below it instead of sitting inside the white row. */
  function groupCard(title, desc, rows){
    return '<div class="set-group">'+
      (title?'<div class="set-group-head"><div class="set-group-title">'+title+'</div></div>':'')+
      '<div class="set-group-rows">'+rows.join('')+'</div>'+
      (desc?'<div class="set-group-desc">'+desc+'</div>':'')+'</div>';
  }
  function standalone(it){
    if(!it.desc) return it.html;
    var d = '<div class="set-desc">'+it.desc+'</div>', h = it.html;
    if(h.indexOf(d) >= 0) h = h.replace(d, '');
    else if(h.indexOf('class="set-desc"') >= 0) return h; /* status text, stays in-row */
    return '<div class="set-single">'+h+
      '<div class="set-footnote">'+it.desc+'</div></div>';
  }
  function wrap(list){
    var h = '', buf = null, title = '', desc = '';
    function flush(){
      if(buf && buf.length) h += groupCard(title, desc, buf);
      buf = null; title = ''; desc = '';
    }
    list.forEach(function(it){
      if(it.group){
        flush();
        if(!it.groupEnd){ buf = []; title = it.groupTitle; desc = it.groupDesc; }
      }
      else if(buf) buf.push(it.html);
      else h += standalone(it);
    });
    flush();
    return h;
  }
  if(q){
    var h = '', found = 0;
    SET_CATS.forEach(function(c){
      var hits = all[c[0]].filter(function(it){
        return !it.group && (it.label+' '+(it.desc||'')).toLowerCase().indexOf(q)>=0;
      });
      if(hits.length){
        found += hits.length;
        h += groupCard(c[1], '', hits.map(function(it){ return it.html; }));
      }
    });
    return found ? h : '<div class="empty">没有匹配「'+esc(state.setQuery)+'」的设置项</div>';
  }
  return wrap(all[state.setCat]||[]);
}
function resetSetPane(){
  scrollMemo['set-pane'] = 0;
  var p = spaceQuery('.set-pane');
  if(p) p.scrollTop = 0;
}
function settingsHtml(){
  var cats = SET_CATS.map(function(c){
    return '<button class="set-cat '+(state.setCat===c[0]&&!state.setQuery?'on':'')+
      '" data-set-cat="'+c[0]+'"><span class="set-cat-dot"></span>'+c[1]+'</button>';
  }).join('');
  var cur = SET_CATS.filter(function(c){ return c[0]===state.setCat; })[0] || SET_CATS[0];
  var paneHead = state.setQuery
    ? '<div class="set-pane-title">搜索结果</div>'+
      '<div class="set-pane-sub">「'+esc(state.setQuery)+'」· 在全部设置中查找</div>'
    : '<div class="set-pane-title">'+cur[1]+'</div>';
  var anim = state.setPaneAnim ? ' anim' : '';
  state.setPaneAnim = false;
  return '<div class="scrim '+(state.settings?'open':'')+(enterFlags.settings?' enter':'')+'" id="scrim"><div class="modal wide set-modal" role="dialog" aria-label="设置">'+
    '<div class="set-layout">'+
      '<div class="set-side">'+
        '<div class="set-side-title">设置</div>'+
        '<div class="searchbox set-search">'+ICON.search+
          '<input id="set-search" type="text" placeholder="搜索设置" value="'+esc(state.setQuery||'')+'" autocomplete="off">'+
          (state.setQuery?'<button class="search-clear" id="set-search-clear" aria-label="清除">'+ICON.x+'</button>':'')+
        '</div>'+
        '<nav class="set-cats" data-scroll="set-cats" aria-label="设置分类">'+cats+'</nav>'+
      '</div>'+
      '<div class="set-main-col">'+
        '<div class="set-head"><div class="set-head-main">'+paneHead+'</div>'+
          '<button class="set-x" id="settings-close" aria-label="关闭">'+ICON.x+'</button></div>'+
        '<div class="set-pane" data-scroll="set-pane"><div class="set-pane-inner'+anim+'">'+
          settingsPaneHtml()+'</div></div>'+
        '<div class="set-foot"><span class="set-foot-note">外观与主题即时生效；其余选项点「保存」应用</span>'+
          '<button class="btn" id="settings-cancel">关闭</button>'+
          '<button class="btn btn-primary" id="settings-save">保存</button></div>'+
      '</div>'+
    '</div>'+
  '</div></div>';
}

/* ---------------- modals ---------------- */
function realPools(){
  if(SNAP && SNAP.proxyPools && SNAP.proxyPools.length)
    return SNAP.proxyPools.map(function(p){
      return {id:p.id, name:p.name, autoBest:!!p.autoBest}; });
  return [{id:'manual', name:MANUAL_POOL.name, autoBest:!!MANUAL_POOL.autoSelect}]
    .concat(SUBS.map(function(sb){
      return {id:sb.id, name:sb.name, autoBest:!!sb.autoSelect}; }));
}
/* account proxy picker, split into 直连 / 本地端口 / 机场.
   Local rows carry the resolved node IP; the 机场 group holds each
   real pool (its 自动最优 first) plus the manually added nodes —
   no separate 手动节点 group. 真池可同时含订阅节点与手动行，
   手动行按其所属真池归组；无真池归属的（预览演示）兜底列在机场末尾。 */
function proxyOptionsHtml(selected, name){
  function rowHtml(r){
    var kind = r.tag==='自动最优' ? ' auto-row' : r.local ? ' local-row' : '';
    return '<button class="radio-row'+kind+' '+(selected===r.id?'on':'')+'" data-proxy-pick="'+r.id+'" data-proxy-name="'+name+'">'+
      '<span class="radio-dot"></span><span class="radio-main"><span class="radio-name">'+esc(r.name)+
      (r.tag?'<span class="tag '+(r.tag==='自动最优'?'auto':'src')+'">'+esc(r.tag)+'</span>':'')+'</span>'+
      '<div class="radio-sub">'+r.sub+'</div></span></button>';
  }
  function nodeRow(n, tag){
    var sub = esc(n.proto)+' · '+esc(n.host)+':'+esc(n.port);
    if(isLocalNode(n))
      sub += ' · '+(n.exitIp
        ? '<span class="ip-wrap">节点 IP <span class="node-ip">'+esc(n.exitIp)+'</span>'+
          (n.exitRegion?'（'+esc(n.exitRegion)+'）':'')+'</span>'
        : '节点 IP 待解析，测速后显示');
    sub += ' · <span class="ip-wrap">'+(n.latency==null?'超时':n.latency+' ms')+'</span>';
    return {id:n.id, name:n.name+(nodeEnabled(n)?'':'（已停用）'),
      tag:tag||'', local:isLocalNode(n), sub:sub};
  }
  function autoRow(pl){
    var pid = pl.id==='manual' || (MANUAL_POOL.realPoolId && pl.id===MANUAL_POOL.realPoolId)
      ? 'manual' : pl.id;
    var best = bestNodeInPool(pid);
    return {id:'auto:'+pid, name:pid==='manual' ? MANUAL_POOL.name : pl.name, tag:'自动最优',
      sub:(pl.autoBest ? '每 5 分钟测速，自动切最快节点（粘性，不频繁跳）'
                      : '选它会自动开启本池测速选优，自动切最快节点')+
          (best ? ' · 当前 '+esc(best.name)+
            (isLocalNode(best)?' · '+esc(nodeIpText(best)):'')+
            '（'+best.latency+' ms）' : ' · 暂无可用节点')};
  }
  function pickable(n){ return nodeEnabled(n) || n.id===selected; }
  var localRows = NODES.filter(function(n){ return proxyCatOf(n)==='local' && pickable(n); })
    .map(function(n){ return nodeRow(n); });
  var airportRows = [], listed = {};
  localRows.forEach(function(r){ listed[r.id] = 1; });
  realPools().forEach(function(pl){
    var poolNodes = NODES.filter(function(n){
      return proxyCatOf(n)==='airport' && pickable(n) && !listed[n.id] &&
        (n.poolId===pl.id || (isSubNode(n) && n.source===pl.id));
    });
    var autoId = 'auto:'+(pl.id==='manual' ||
      (MANUAL_POOL.realPoolId && pl.id===MANUAL_POOL.realPoolId) ? 'manual' : pl.id);
    /* 池里只有本地端口节点时自动最优也照常可选（行在机场组，
       当前最优的节点 IP 写在副标题里） */
    var poolHasAny = NODES.some(function(n){
      return nodeEnabled(n) && (n.poolId===pl.id || (isSubNode(n) && n.source===pl.id));
    });
    if(poolHasAny || selected===autoId) airportRows.push(autoRow(pl));
    poolNodes.forEach(function(n){
      listed[n.id] = 1;
      var tag = isSubNode(n) ? poolName(poolIdOf(n))
        : (n.poolId && MANUAL_POOL.realPoolId && n.poolId!==MANUAL_POOL.realPoolId
            ? poolName(n.poolId) : '');
      airportRows.push(nodeRow(n, tag));
    });
  });
  /* 无真池归属的机场节点（预览演示数据）兜底，不漏行 */
  NODES.filter(function(n){
      return proxyCatOf(n)==='airport' && pickable(n) && !listed[n.id]; })
    .forEach(function(n){
      listed[n.id] = 1;
      airportRows.push(nodeRow(n, isSubNode(n) ? poolName(poolIdOf(n)) : ''));
    });
  var directRows = [{id:'direct', name:'直连（不走代理）', sub:'国内站点或本机网络直达'}];
  /* 当前绑定不在列表里（独立代理 URL / 已删节点）也要能看见、能改掉 */
  if(selected && selected!=='direct' && !listed[selected] &&
     !airportRows.some(function(r){ return r.id===selected; })){
    var cur = {id:selected, name:proxyLabel(selected), tag:'当前', sub:'当前绑定'};
    if(selected.indexOf('url:')===0 &&
       isLocalHost((parseNodeLink(selected.slice(4))||{}).host)) localRows.push(cur);
    else airportRows.push(cur);
  }
  var cats = [
    {t:'直连', rows:directRows},
    {t:'本地端口', rows:localRows,
     empty:'还没有本地端口节点，去代理池点「本地端口」添加'},
    {t:'机场', rows:airportRows,
     empty:'还没有机场节点，去代理池点「导入订阅」或「添加节点」'}
  ];
  return '<div class="proxy-options">'+cats.map(function(c){
    var count = c.rows.filter(function(r){ return r.tag!=='自动最优'; }).length;
    return '<div class="proxy-cat"><div class="proxy-cat-t">'+c.t+
      (c.t==='直连'?'':'<span class="proxy-cat-n">'+count+' 个节点</span>')+'</div>'+
      '<div class="form-group">'+
      (c.rows.length ? c.rows.map(rowHtml).join('')
        : '<div class="proxy-empty">'+c.empty+'</div>')+
      '</div></div>';
  }).join('')+'</div>';
}
function modalShell(title, body, foot, wide){
  return '<div class="scrim open'+(enterFlags.modal?' enter':'')+'" id="modal-scrim"><div class="modal '+(wide?'wide':'')+'" role="dialog" aria-label="'+esc(title)+'">'+
    '<div class="modal-head"><span class="modal-title">'+esc(title)+'</span>'+
      '<button class="hdr-btn modal-close" data-modal-close aria-label="关闭">'+ICON.x+'</button></div>'+
    '<div class="modal-body" data-scroll="modal">'+body+'</div>'+
    (foot?'<div class="modal-foot">'+foot+'</div>':'')+
  '</div></div>';
}
function accountModalHtml(m){
  var a = acc(m.id), tab = m.tab||'basic', isGroup = a.prov==='group';
  var tabs = isGroup
    ? [['basic','基本']]
    : a.prov==='ext'
      ? [['basic','基本'],['proxy','代理']]
      : [['basic','基本'],['proxy','代理'],['cookie','Cookie / 登录态']];
  var body = tabs.length>1 ? '<div class="modal-tabs"><span class="mthumb"></span>'+tabs.map(function(t){
    return '<button data-acc-tab="'+t[0]+'" class="'+(tab===t[0]?'on':'')+'">'+t[1]+'</button>';
  }).join('')+'</div>' : '';
  if(tab==='basic'){
    body += '<div class="acc-head">'+
      '<div class="avatar" style="background:'+a.color+';width:52px;height:52px;flex-basis:52px;font-size:18px">'+esc(a.letter)+'</div>'+
      '<div><div class="acc-head-name">'+esc(a.name)+'</div>'+
      '<div class="d-desc">'+esc(prov(a.prov).label)+' · '+stateLabel(a)+'</div></div></div>'+
      '<div class="form-group"><div class="field"><label>'+(isGroup?'群名称':'账号名称')+'</label>'+
      '<input class="f-input" id="acc-name" type="text" value="'+esc(m.nameVal!=null?m.nameVal:a.name)+'"></div>';
    if(!isGroup){
      body += '<div class="field"><label>'+(a.prov==='ext'?'接口地址 / 本地命令':'邮箱 / 登录账号')+'</label>'+
        '<input class="f-input" id="acc-email" type="text" value="'+esc(m.emailVal!=null?m.emailVal:(a.email||''))+'" placeholder="name@example.com"></div>'+
        '<div class="field"><label>平台</label><input class="f-input" type="text" value="'+esc(prov(a.prov).label)+'" disabled></div>'+
        '<div class="field"><label>备注</label><input class="f-input" id="acc-note" type="text" value="'+esc(m.noteVal!=null?m.noteVal:(a.note||''))+'" placeholder="可选，只在本机显示"></div>';
    }
    body += '</div>';
  } else if(tab==='proxy'){
    body += '<div class="imp-note" style="margin:0 2px 14px">只影响这个账号。按直连、本地端口、机场分类；本地端口显示解析出的节点 IP，选「自动最优」绑整池、测速后切最快，选单个节点则固定不动。</div>'+
      proxyOptionsHtml(m.proxyPick||a.proxy||'direct','acc')+
      '<div class="imp-head"><span class="imp-head-t">专属前置代理</span></div>'+
      '<div class="form-group"><div class="field field-stack"><label>前置代理链接</label>'+
      '<textarea class="f-input link-area" id="acc-front" spellcheck="false" '+
        'placeholder="粘贴节点链接，如 vless://… / ss://…，本地端口可裸写 127.0.0.1:7890">'+
        esc(m.frontLink!=null?m.frontLink:(a.frontProxy?a.frontProxy.link:''))+'</textarea>'+
      '<div class="local-presets">'+
        '<button class="preset-chip local-preset" data-front-local="SOCKS5" title="填入本地端口 SOCKS5">'+ICON.plug+'<span class="lp-main"><span class="lp-proto">SOCKS5</span><span class="lp-addr">127.0.0.1:7890</span></span></button>'+
        '<button class="preset-chip local-preset" data-front-local="HTTP" title="填入本地端口 HTTP">'+ICON.plug+'<span class="lp-main"><span class="lp-proto">HTTP</span><span class="lp-addr">127.0.0.1:7890</span></span></button>'+
      '</div></div></div>'+

      (m.frontStatus ? '<div class="front-status '+m.frontStatus.cls+'">'+esc(m.frontStatus.text)+'</div>' : '')+
      '<div class="imp-ops"><button class="btn btn-sm" id="front-parse">解析链接</button>'+

      ((m.frontLink||a.frontProxy) ? '<button class="text-btn" id="front-clear">清除前置代理</button>' : '')+'</div>'+
      '<div class="imp-note">优先级：前置代理 &gt; 上面绑定的节点 &gt; 直连。流量先经过前置代理，再走绑定的节点；留空则不使用。只对这个账号生效，不进代理池。</div>'+
      '<div class="form-group" style="margin-top:14px"><div class="field"><label>落地代理直连</label>'+
      '<button type="button" class="switch '+((m.skipSys!=null?m.skipSys:!!a.proxySkipSystemProxy)?'on':'')+'" id="acc-skip-sys" aria-label="落地代理直连"></button></div>'+
      '<div class="d-desc" style="padding:0 14px 12px">开：绑定的落地节点不经系统代理/全局前置、直连落地 IP（填了专属前置代理时不生效）。</div></div>';
  } else {
    body += '<div class="d-desc" style="margin-bottom:12px">登录态保存在本机隔离空间。粘贴新的 Cookie 可直接恢复登录，不用走网页登录。</div>'+
      '<div class="form-group"><div class="field field-stack"><label>Cookie</label>'+
      '<textarea class="f-input" id="acc-cookie" spellcheck="false" placeholder="粘贴新 Cookie 点保存导入；已保存的登录态不回显">'+esc(m.cookieVal||'')+'</textarea></div></div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">'+
        '<button class="btn btn-sm" id="cookie-copy">复制 Cookie</button>'+
        '<button class="btn btn-sm" id="cookie-import">从剪贴板导入</button>'+
        '<button class="btn btn-sm btn-danger" id="cookie-clear">清除登录态</button></div>';
  }
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="acc-save">保存</button>';
  return modalShell(isGroup?'群聊设置':'账号设置', body, foot);
}
/* ---------- add / edit platform (rail + and icon right-click) ---------- */
var PLAT_COLORS = ['#64748b','#d97757','#10a37f','#4285f4','#4d6bfe','#07c160','#6366f1','#f59e0b','#ec4899','#0ea5e9'];
function platTileHtml(p, cls){
  if(p.id==='group')
    return '<span class="'+cls+'" style="background:var(--g-ctl);color:var(--g-ink)">'+ICON.users+'</span>';
  return '<span class="'+cls+provTileCls(p)+'" style="background:'+esc(p.color)+'">'+provIcon(p)+'</span>';
}
function platSwatchesHtml(cur){
  return '<div class="swatches plat-swatches">'+PLAT_COLORS.map(function(c){
    return '<button class="swatch '+(cur===c?'on':'')+'" data-plat-color="'+c+
      '" style="background:'+c+';color:'+c+'" aria-label="图标颜色"></button>';
  }).join('')+'</div>';
}
function addPlatformModalHtml(m){
  var hidden = PROVIDERS.slice(1).filter(function(p){ return !railShown(p.id); });
  var rows = hidden.length ? hidden.map(function(p){
      var n = ACCOUNTS.filter(function(a){ return a.prov===p.id; }).length;
      return '<button class="radio-row plat-row" data-plat-show="'+p.id+'">'+
        platTileHtml(p,'rail-toggle-ic')+
        '<span class="radio-main"><span class="radio-name">'+esc(p.label)+'</span>'+
        '<div class="radio-sub">'+(p.url?esc(p.url)+' · ':'')+(n?n+' 个账号':'暂无账号')+'</div></span>'+
        '<span class="plat-add-pill">'+ICON.plus+'添加</span></button>';
    }).join('')
    : '<div class="plat-empty">全部平台都已在左栏显示。</div>';
  var body =
    '<div class="imp-head" style="margin-top:2px"><span class="imp-head-t">未显示的平台</span></div>'+
    '<div class="form-group">'+rows+'</div>'+
    '<div class="imp-head"><span class="imp-head-t">自定义平台</span></div>'+
    '<div class="form-group">'+
      '<div class="field"><label>平台名称</label>'+
        '<input class="f-input" id="plat-new-name" type="text" placeholder="例如：某 AI 站点" value="'+esc(m.name||'')+'"></div>'+
      '<div class="field"><label>站点地址</label>'+
        '<input class="f-input" id="plat-new-url" type="text" placeholder="https://example.com/chat（可选）" value="'+esc(m.url||'')+'"></div>'+
      '<div class="field"><label>图标字</label>'+
        '<input class="f-input" id="plat-new-letter" type="text" maxlength="2" placeholder="默认取名称首字" value="'+esc(m.letter||'')+'"></div>'+
      '<div class="field"><label>图标颜色</label>'+platSwatchesHtml(m.color||PLAT_COLORS[0])+'</div>'+
    '</div>'+
    '<div class="d-desc" style="margin-top:12px">添加后图标出现在左栏底部，点它筛选该平台的账号；右键图标可再编辑或隐藏。</div>';
  var foot = '<button class="btn" data-modal-close>关闭</button>'+
    '<button class="btn btn-primary" id="plat-custom-create">添加自定义平台</button>';
  return modalShell('添加平台', body, foot);
}
function editPlatformModalHtml(m){
  var p = prov(m.id);
  var canStyle = !p.icon && p.id!=='group';
  var body =
    '<div class="acc-head">'+platTileHtml(p,'plat-preview-ic')+
      '<div><div class="acc-head-name">'+esc(p.label)+'</div>'+
      '<div class="d-desc">'+(p.custom?(p.url?esc(p.url):'自定义平台')
        : p.id==='group'?'群聊入口':'内置平台')+'</div></div></div>'+
    '<div class="form-group">'+
      '<div class="field"><label>显示名称</label>'+
        '<input class="f-input" id="plat-edit-name" type="text" value="'+esc(m.name!=null?m.name:p.label)+'"></div>'+
      (p.custom
        ? '<div class="field"><label>站点地址</label>'+
          '<input class="f-input" id="plat-edit-url" type="text" placeholder="https://example.com/chat" value="'+esc(m.url!=null?m.url:(p.url||''))+'"></div>'
        : '')+
      (canStyle
        ? '<div class="field"><label>图标字</label>'+
          '<input class="f-input" id="plat-edit-letter" type="text" maxlength="2" value="'+esc(m.letter!=null?m.letter:p.letter)+'"></div>'+
          '<div class="field"><label>图标颜色</label>'+platSwatchesHtml(m.color||p.color)+'</div>'
        : '')+
      '<div class="field"><label>左栏显示</label>'+
        '<button type="button" class="switch '+(m.visible?'on':'')+'" id="plat-visible-toggle"'+
        ' role="switch" aria-checked="'+(!!m.visible)+'" aria-label="左栏显示"></button>'+
        '<span style="font-size:13px;color:var(--g-sub);white-space:nowrap">关掉后点「+」加回</span></div>'+
    '</div>';
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="plat-edit-save">保存</button>';
  return modalShell('编辑平台', body, foot);
}
function newAccountModalHtml(m){
  var provs = PROVIDERS.slice(2).concat([{id:'custom',label:'自定义站点',letter:'+',color:'#64748b'}]);
  var body = '<div class="form-group"><div class="field field-stack"><label>平台</label><div class="tile-grid">'+
    provs.map(function(p){
      return '<button class="prov-tile '+(m.prov===p.id?'on':'')+'" data-new-prov="'+p.id+'">'+
        '<span class="avatar'+provTileCls(p)+'" style="background:'+p.color+'">'+provIcon(p)+'</span>'+p.label+'</button>';
    }).join('')+'</div></div>';
  if(m.prov==='custom'){
    body += '<div class="field"><label>站点名称</label><input class="f-input" id="new-name" type="text" placeholder="例如：某 AI 站点" value="'+esc(m.name||'')+'"></div>'+
      '<div class="field"><label>站点地址</label><input class="f-input" id="new-url" type="text" placeholder="https://example.com/chat" value="'+esc(m.url||'')+'"></div>';
  } else if(m.prov==='ext'){
    body += '<div class="field"><label>账号名称</label>'+
      '<input class="f-input" id="new-name" type="text" placeholder="例如：本地 CLI / 中转 API" value="'+esc(m.name||'')+'"></div>'+
      '<div class="field"><label>接口地址 / 本地命令</label>'+
      '<input class="f-input" id="new-email" type="text" placeholder="https://api.example.net/v1 或 claude --model sonnet" value="'+esc(m.email||'')+'"></div>'+
      '<div class="field"><label>API Key / 模型（可选）</label>'+
      '<input class="f-input" id="new-key" type="password" placeholder="API 填 Key，CLI 可填模型名" value="'+esc(m.key||'')+'"></div>';
  } else {
    body += '<div class="field"><label>账号名称</label>'+
      '<input class="f-input" id="new-name" type="text" placeholder="例如：'+esc(prov(m.prov).label)+' 工作号" value="'+esc(m.name||'')+'"></div>'+
      '<div class="field"><label>邮箱 / 登录账号</label>'+
      '<input class="f-input" id="new-email" type="text" placeholder="name@example.com" value="'+esc(m.email||'')+'"></div>';
  }
  /* same 直连 / 本地端口 / 机场 order as the account picker */
  var proxyOpts = [['direct','直连（不走代理）']];
  NODES.filter(function(n){ return proxyCatOf(n)==='local' && nodeEnabled(n); })
    .forEach(function(n){
      proxyOpts.push([n.id, '本地端口 · '+n.host+':'+n.port+' · '+nodeIpText(n)]);
    });
  var listedOpt = {};
  proxyOpts.forEach(function(o){ listedOpt[o[0]] = 1; });
  realPools().forEach(function(pl){
    var pid = (MANUAL_POOL.realPoolId && pl.id===MANUAL_POOL.realPoolId) ? 'manual' : pl.id;
    var poolNodes = NODES.filter(function(n){
      return proxyCatOf(n)==='airport' && nodeEnabled(n) && !listedOpt[n.id] &&
        (n.poolId===pl.id || (isSubNode(n) && n.source===pl.id));
    });
    var poolHasAny = NODES.some(function(n){
      return nodeEnabled(n) && (n.poolId===pl.id || (isSubNode(n) && n.source===pl.id));
    });
    if(poolHasAny) proxyOpts.push(['auto:'+pid,
      '机场 · '+(pid==='manual' ? MANUAL_POOL.name : pl.name)+' · 自动最优']);
    poolNodes.forEach(function(n){
      listedOpt[n.id] = 1;
      var head = isSubNode(n) ? '机场 · '+poolName(poolIdOf(n))+' · '
        : (n.poolId && MANUAL_POOL.realPoolId && n.poolId!==MANUAL_POOL.realPoolId
            ? '机场 · '+poolName(n.poolId)+' · ' : '机场 · ');
      proxyOpts.push([n.id, head+n.name+' · '+(n.latency==null?'超时':n.latency+' ms')]);
    });
  });
  NODES.filter(function(n){
      return proxyCatOf(n)==='airport' && nodeEnabled(n) && !listedOpt[n.id]; })
    .forEach(function(n){
      proxyOpts.push([n.id, '机场 · '+(isSubNode(n) ? poolName(poolIdOf(n))+' · ' : '')+
        n.name+' · '+(n.latency==null?'超时':n.latency+' ms')]);
    });
  DD_OPTS.newProxy = proxyOpts;
  var curProxy = proxyOpts.filter(function(o){ return o[0]===(m.proxy||'direct'); })[0] || proxyOpts[0];
  body += '<div class="field"><label>代理</label>'+
    ddBtnHtml('id="new-proxy" data-dd-proxy="1" data-dd-val="'+esc(curProxy[0])+'"',
      curProxy[1], 'dd-full')+'</div>'+
    (m.prov==='ext' ? '</div><div class="d-desc">API / CLI 账号不走网页登录；填接口地址走 API，填本地命令走 CLI。</div>'
    : '<div class="field"><label>登录方式</label>'+
      segHtml('new-login',[['web','网页登录'],['cookie','Cookie 导入']],m.login||'web').replace('class="seg"','class="seg full"')+'</div>'+
      '<div class="field field-stack" id="new-cookie-wrap" style="'+(m.login==='cookie'?'':'display:none')+'"><label>Cookie</label>'+
      '<textarea class="f-input" id="new-cookie" placeholder="粘贴 Cookie，创建后直接处于登录状态"></textarea></div></div>'+
      '<div class="d-desc">新账号有独立的隔离空间，登录态互不影响。</div>');
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="new-create">'+(m.prov==='ext'?'创建账号':m.login==='cookie'?'创建账号':'创建并登录')+'</button>';
  return modalShell('新增账号', body, foot);
}
function newGroupModalHtml(m){
  var body = '<div class="form-group"><div class="field"><label>群名称</label>'+
    '<input class="f-input" id="group-name" type="text" placeholder="例如：多 AI 协同群" value="'+esc(m.name||'')+'"></div>'+
    '<div class="field field-stack"><label>成员（已选 '+(m.members||[]).length+'）</label><div class="chip-wrap">'+
    ACCOUNTS.filter(function(x){return x.prov!=='group';}).map(function(x){
      var on = (m.members||[]).indexOf(x.id)>=0;
      return '<button class="member-chip '+(on?'on':'')+'" data-newgroup-member="'+x.id+'">'+plainAvatar(x)+esc(x.name)+'</button>';
    }).join('')+'</div></div></div><div class="d-desc">你在群里发一条，成员账号各自回复；群知识库与群附件在群聊设置里管理。</div>';
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="group-create">创建群聊</button>';
  return modalShell('发起多 AI 群聊', body, foot);
}
function nodeModalHtml(m){
  var n = m.id?node(m.id):null;
  var proto = m.proto||(n?n.proto:'SOCKS5');
  var protoOpts = [['SOCKS5','SOCKS5'],['HTTP','HTTP'],['HTTPS','HTTPS']];
  if(!protoOpts.some(function(o){ return o[0]===proto; })) protoOpts.unshift([proto,proto]);
  function val(key, fallback){ return m[key]!=null ? m[key] : fallback; }
  var src = n && n.source && n.source!=='manual' ? sub(n.source) : null;
  var body =
    (src ? '<div class="imp-note" style="margin:0 2px 12px">订阅节点不可编辑；不想用可回代理池停用它。</div>' : '')+
    '<div class="form-group"><div class="field field-stack"><label>节点链接（可选）</label>'+
    '<textarea class="f-input link-area" id="node-link" spellcheck="false" '+
      'placeholder="粘贴 vless:// / ss:// / trojan:// 等链接，本地端口可裸写 127.0.0.1:7890，点解析自动填入下面">'+
      esc(val('linkVal', n&&n.link?n.link:''))+'</textarea>'+
    (n ? '' :
      '<div class="local-presets">'+
        '<button class="preset-chip local-preset" data-local-preset="SOCKS5" title="填入本地端口 SOCKS5">'+ICON.plug+'<span class="lp-main"><span class="lp-proto">SOCKS5</span><span class="lp-addr">127.0.0.1:7890</span></span></button>'+
        '<button class="preset-chip local-preset" data-local-preset="HTTP" title="填入本地端口 HTTP">'+ICON.plug+'<span class="lp-main"><span class="lp-proto">HTTP</span><span class="lp-addr">127.0.0.1:7890</span></span></button>'+
      '</div>')+
    '</div></div>'+
    (m.linkStatus ? '<div class="front-status '+m.linkStatus.cls+'">'+esc(m.linkStatus.text)+'</div>' : '')+
    '<div class="imp-ops" style="margin-bottom:16px"><button class="btn btn-sm" id="node-link-parse">解析并填入</button></div>'+
    '<div class="form-group"><div class="field"><label>节点名称</label>'+
    '<input class="f-input" id="node-name" type="text" placeholder="例如：香港 03" value="'+esc(val('nameVal', n?n.name:''))+'"></div>'+
    '<div class="field"><label>协议</label>'+
    segHtml('node-proto',protoOpts,proto).replace('class="seg"','class="seg full"')+'</div>'+
    '<div class="field"><label>服务器地址</label>'+
    '<input class="f-input" id="node-host" type="text" placeholder="hk3.proxy.example.net 或 127.0.0.1" value="'+esc(val('hostVal', n?n.host:''))+'"></div>'+
    '<div class="field"><label>端口</label>'+
    '<input class="f-input" id="node-port" type="number" placeholder="1080" value="'+esc(val('portVal', n?n.port:''))+'"></div>'+
    '<div class="field"><label>用户名（可选）</label>'+
    '<input class="f-input" id="node-user" type="text" value="'+esc(val('userVal', n&&n.user?n.user:''))+'"></div>'+
    '<div class="field"><label>密码（可选）</label>'+
    '<input class="f-input" id="node-pass" type="password" value="'+esc(val('passVal', n&&n.pass?n.pass:''))+'"></div>'+
    '<div class="field"><label>时区</label>'+
    segHtml('node-tz',[['Asia/Shanghai','上海'],['Asia/Hong_Kong','香港'],['Asia/Tokyo','东京'],['America/Los_Angeles','洛杉矶']],
      val('tzVal', n&&n.tz?n.tz:'Asia/Shanghai')).replace('class="seg"','class="seg full"')+'</div>'+
    '<div class="field"><label>绕过 TUN</label>'+
    '<button type="button" class="switch '+(val('bypassVal', n?!!n.bypassTun:false)?'on':'')+'" id="node-bypass" aria-label="绕过 TUN"></button></div></div>'+
    '<div class="imp-note">保存后会自动测速一次；账号绑定在代理池页或账号设置里改。</div>';
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="node-save">'+(n?'保存':'添加并测速')+'</button>';
  return modalShell(n?'编辑节点':'添加节点', body, foot);
}
function reloginModalHtml(m){
  var a = acc(m.id);
  var body = '<div class="acc-head">'+
    '<div class="avatar" style="background:'+a.color+';width:52px;height:52px;flex-basis:52px;font-size:18px">'+esc(a.letter)+'</div>'+
    '<div><div class="acc-head-name">'+esc(a.name)+'</div>'+
    '<div class="d-desc">'+esc(prov(a.prov).label)+' · '+esc(a.email||'')+'</div></div></div>'+
    '<div class="modal-tabs"><span class="mthumb"></span><button data-login-tab="web" class="'+(m.tab!=='qr'?'on':'')+'">账号密码</button>'+
    '<button data-login-tab="qr" class="'+(m.tab==='qr'?'on':'')+'">扫码登录</button></div>';
  if(m.tab==='qr'){
    body += '<div class="qr-box"><i></i></div><div class="center-note">用手机扫码确认后，这里会自动恢复登录</div>';
  } else {
    body += '<div class="form-group"><div class="field"><label>邮箱 / 登录账号</label>'+
      '<input class="f-input" id="login-email" type="text" value="'+esc(a.email||'')+'"></div>'+
      '<div class="field"><label>密码</label><input class="f-input" id="login-pass" type="password" placeholder="输入密码"></div></div>'+
      '<div class="d-desc">在隔离空间里打开官方登录页，凭据不经过Stack服务器。</div>';
  }
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="login-go">'+(m.tab==='qr'?'已扫码，确认登录':'登录')+'</button>';
  return modalShell('重新登录', body, foot);
}

function importPreviewHtml(m){
  if(!m.preview) return '';
  var list = m.preview, sel = list.filter(function(x){ return x.sel; }).length;
  var kindLab = {url:'订阅链接', clash:'Clash 订阅', base64:'Base64 订阅', links:'节点链接'}[m.previewKind]||'';
  return '<div class="imp-head"><span class="imp-head-t" id="imp-count">解析到 '+list.length+
      ' 个节点 · 已选 '+sel+'</span>'+
    (kindLab?'<span class="tag src">'+kindLab+'</span>':'')+'<span class="spacer"></span>'+
    '<button class="text-btn" id="imp-all">全选</button>'+
    '<button class="text-btn" id="imp-none">清空</button></div>'+
    '<div class="form-group imp-list">'+list.map(function(x,i){
      return '<button class="imp-row'+(x.sel?' on':'')+(x.dup?' dup':'')+'" data-imp-row="'+i+'" '+
        (x.dup?'disabled':'')+'>'+
        '<span class="check-dot">'+ICON.check+'</span>'+
        '<span class="imp-main"><span class="imp-name">'+esc(x.name)+
          '<span class="tag web">'+esc(x.proto)+'</span>'+
          (isLocalHost(x.host)?'<span class="tag local">本地端口</span>':'')+
          (x.dup?'<span class="tag off">已在代理池</span>':'')+
          (x.inSub?'<span class="tag src">已在订阅中</span>':'')+'</span>'+
          '<span class="imp-host">'+esc(x.host)+':'+x.port+
          (isLocalHost(x.host)
            ? ' · '+(x.exitState==='resolving' ? '节点 IP 解析中…'
              : x.exitIp ? '节点 IP '+esc(x.exitIp)+(x.exitRegion?'（'+esc(x.exitRegion)+'）':'')
              : '节点 IP 待解析，导入测速后显示')
            : '')+
          '</span></span></button>';
    }).join('')+'</div>'+
    (m.previewBad ? '<div class="imp-note err">有 '+m.previewBad+' 行无法识别，已跳过。</div>' : '')+
    (m.existingSubId ? '<div class="imp-note">勾选 = 启用。取消勾选的节点会停用；订阅里已消失的节点会被移除，绑定它的账号改走直连。</div>' : '');
}
function importModalHtml(m){
  var tab = m.tab||'sub';
  var body = '<div class="modal-tabs"><span class="mthumb"></span>'+
    '<button data-import-tab="sub" class="'+(tab==='sub'?'on':'')+'">订阅链接</button>'+
    '<button data-import-tab="links" class="'+(tab==='links'?'on':'')+'">节点链接</button></div>';
  if(tab==='sub'){
    body += '<div class="form-group">'+
      '<div class="field"><label>订阅名称</label>'+
      '<input class="f-input" id="imp-name" type="text" placeholder="可选，默认用订阅域名" value="'+esc(m.name||'')+'"></div>'+
      '<div class="field field-stack"><label>订阅链接</label>'+
      '<textarea class="f-input link-area" id="imp-sub-text" spellcheck="false" '+
        'placeholder="粘贴机场订阅链接（Clash / Base64 格式均可），也可以直接粘贴订阅内容">'+
        esc(m.subText||'')+'</textarea></div>'+
      '</div>'+
      '<div class="imp-ops"><button class="btn btn-sm" id="imp-parse">解析预览</button>'+
      '<button class="text-btn" id="imp-sample">填入示例</button></div>'+
      '<div class="imp-note">支持 Clash / Base64 订阅链接，也能直接粘贴 vless://、ss:// 等节点链接；解析后勾选要启用的节点再导入。订阅只手动更新，在代理池点「更新订阅」。</div>';
  } else {
    body += '<div class="form-group"><div class="field field-stack"><label>节点链接</label>'+
      '<textarea class="f-input link-area" id="imp-links-text" spellcheck="false" style="min-height:118px" '+
        'placeholder="每行一条节点链接，例如：&#10;vless://…#香港 01&#10;socks5://127.0.0.1:7890#本地端口&#10;http://127.0.0.1:17891-17895">'+
        esc(m.linksText||'')+'</textarea></div></div>'+
      '<div class="imp-ops"><button class="btn btn-sm" id="imp-parse">解析预览</button>'+
      '<button class="text-btn" id="imp-sample">填入示例</button></div>'+
      '<div class="imp-note">支持 vless / vmess / ss / trojan / hysteria2 / socks5 / http，每行一条；本地端口（socks5://127.0.0.1:7890）、模板（{account}）与端口段（17891-17895）也可导入。导入的节点单独存在，不随订阅更新。</div>';
  }
  if(m.parseError) body += '<div class="imp-note err">'+esc(m.parseError)+'</div>';
  body += importPreviewHtml(m);
  var sel = m.preview ? m.preview.filter(function(x){ return x.sel; }).length : 0;
  var foot = '<button class="btn" data-modal-close>取消</button>'+
    '<button class="btn btn-primary" id="imp-confirm" '+
      ((!m.preview || (!m.existingSubId && !sel)) ? 'disabled' : '')+'>'+
      (m.existingSubId ? '应用更新' : '导入所选节点'+(sel?'（'+sel+'）':''))+'</button>';
  return modalShell(m.existingSubId ? '更新订阅' : '导入代理', body, foot, true);
}
function modalHtml(){
  var m = state.modal;
  if(!m) return '';
  if(m.type==='account') return accountModalHtml(m);
  if(m.type==='newAccount') return newAccountModalHtml(m);
  if(m.type==='newGroup') return newGroupModalHtml(m);
  if(m.type==='addPlatform') return addPlatformModalHtml(m);
  if(m.type==='editPlatform') return editPlatformModalHtml(m);
  if(m.type==='node') return nodeModalHtml(m);
  if(m.type==='importSub') return importModalHtml(m);
  if(m.type==='relogin') return reloginModalHtml(m);
  if(m.type==='confirm'){
    return modalShell(m.title,'<div class="confirm-body">'+esc(m.body)+'</div>',
      '<button class="btn" data-modal-close>取消</button>'+
      '<button class="btn '+(m.danger?'btn-danger':'btn-primary')+'" id="confirm-ok">'+esc(m.okText||'确定')+'</button>');
  }
  if(m.type==='avatar'){
    var a2 = acc(m.id);
    var cols = ['#d97757','#10a37f','#4285f4','#4d6bfe','#07c160','#6366f1','#f59e0b','#ec4899','#64748b'];
    return modalShell('头像设置',
      '<div class="acc-head"><div class="avatar" style="background:'+esc(m.color||a2.color)+';width:52px;height:52px;flex-basis:52px;font-size:18px">'+esc(m.letter||a2.letter)+'</div>'+
      '<div><div class="acc-head-name">'+esc(a2.name)+'</div><div class="d-desc">选底色、改头像字</div></div></div>'+
      '<div class="form-group"><div class="field"><label>底色</label><div class="swatches">'+
      cols.map(function(c){ return '<button class="swatch '+((m.color||a2.color)===c?'on':'')+'" data-avatar-color="'+c+'" style="background:'+c+';color:'+c+'" aria-label="底色"></button>'; }).join('')+
      '</div></div>'+
      '<div class="field"><label>头像字</label><input class="f-input" id="avatar-letter" type="text" maxlength="2" value="'+esc(m.letter||a2.letter)+'"></div></div>',
      '<button class="btn" data-modal-close>取消</button><button class="btn btn-primary" id="avatar-save">保存</button>');
  }
  if(m.type==='tz'){
    var a3 = acc(m.id);
    var tzs = ['Asia/Shanghai','Asia/Hong_Kong','Asia/Taipei','Asia/Tokyo','Asia/Singapore','Europe/London','Europe/Berlin','America/Los_Angeles','America/New_York'];
    return modalShell('时区',
      '<div class="d-desc" style="margin-bottom:12px">「'+esc(a3.name)+'」页面里的时间按这个时区显示。</div>'+
      '<div class="form-group">'+tzs.map(function(z){
        return '<button class="radio-row '+((a3.tz||'Asia/Shanghai')===z?'on':'')+'" data-tz-pick="'+z+'">'+
          '<span class="radio-dot"></span><span class="radio-main"><span class="radio-name">'+z+'</span></span></button>';
      }).join('')+'</div>',
      '<button class="btn" data-modal-close>关闭</button>');
  }
  if(m.type==='quota'){
    var a4 = acc(m.id), q = a4.quota;
    if(!q) return modalShell('额度详情','<div class="d-desc">这个平台不提供额度数据。</div>',
      '<button class="btn" data-modal-close>关闭</button>');
    var reset2 = String(q.text||'').split('·')[1] || '';
    return modalShell('额度详情',
      '<div class="d-group quota-card"><div class="quota-top"><span class="quota-lab">额度剩余</span>'+
      '<span class="quota-pct '+(q.pct<=15?'low':q.pct<=45?'mid':'')+'">'+q.pct+'%</span></div>'+
      quotaBarHtml(q.pct,(q.pct<=15?'low':q.pct<=45?'mid':''),6,true)+
      '<div class="quota-note">'+esc(q.text)+'</div></div>'+
      '<div class="d-group" style="margin-top:12px">'+
      '<div class="kv"><span>本时段已用</span><span>'+(100-q.pct)+'%</span></div>'+
      '<div class="kv"><span>重置</span><span>'+esc(reset2.trim()||'—')+'</span></div>'+
      '<div class="kv"><span>时区</span><span>'+esc(a4.tz||'Asia/Shanghai')+'</span></div>'+
      '<div class="kv"><span>检测方式</span><span>后台每 '+SETTINGS.syncIntervalMin+' 分钟检测在线会话</span></div>'+
      '</div>',
      '<button class="btn" data-modal-close>关闭</button>');
  }
  if(m.type==='groupLib'){
    var g = acc(m.id), isKb = m.lib==='kb';
    var list = isKb ? (g.kb||[]) : (g.files||[]);
    var rows = list.length ? '<div class="form-group">'+list.map(function(f){
      var ext = (f.name.split('.').pop()||'').toUpperCase().slice(0,4);
      return '<div class="file-row" style="cursor:default"><span class="dl-ic">'+esc(ext)+'</span>'+
        '<span class="radio-main"><span class="radio-name">'+esc(f.name)+'</span>'+
        '<div class="radio-sub">'+esc(f.size)+' · '+esc(f.time)+(f.from?' · 来自 '+esc(f.from):'')+(isKb?(f.on?' · 已启用':' · 已停用'):'')+'</div></span>'+
        (isKb ? '<button class="switch '+(f.on?'on':'')+'" data-kb-toggle="'+f.id+'" aria-label="启用知识库文档"></button>' : '')+
        '<button class="icon-act danger" data-lib-del="'+f.id+'" title="移除">'+ICON.trash+'</button></div>';
    }).join('')+'</div>'
      : '<div class="d-desc">'+(isKb?'还没有知识库文档，添加后成员回复时可引用。':'群里还没有附件。')+'</div>';
    return modalShell(isKb?'群知识库':'群附件',
      '<div class="d-desc" style="margin-bottom:12px">'+(isKb?'文档供群成员回复时引用，可逐份启用 / 停用。':'群里发过的文件都在这里，可下载或移除。')+'</div>'+rows,
      '<button class="btn" data-modal-close>关闭</button>'+
      '<button class="btn btn-primary" id="lib-add">'+(isKb?'添加文档':'上传附件')+'</button>');
  }
  if(m.type==='templates'){
    return modalShell('消息模板',
      '<div class="form-group">'+TEMPLATES.map(function(t){
        return '<div class="file-row" style="cursor:default"><span class="radio-main">'+
          '<span class="radio-name">'+esc(t.name)+'</span><div class="radio-sub">'+esc(t.body)+'</div></span>'+
          '<button class="btn btn-sm" data-template-use="'+t.id+'">用到当前对话</button>'+
          '<button class="icon-act danger" data-template-del="'+t.id+'" title="删除模板">'+ICON.trash+'</button></div>';
      }).join('')+'</div>'+
      '<div class="form-group" style="margin-top:12px"><div class="field"><label>新模板名称</label>'+
      '<input class="f-input" id="template-name" type="text" placeholder="例如：翻译润色"></div>'+
      '<div class="field field-stack"><label>模板内容</label>'+
      '<textarea class="f-input" id="template-body" placeholder="插入到输入框的文字"></textarea></div></div>',
      '<button class="btn" data-modal-close>关闭</button><button class="btn btn-primary" id="template-add">添加模板</button>', true);
  }
  if(m.type==='siteRules'){
    return modalShell('站点适配规则',
      '<div class="d-desc" style="margin-bottom:12px">按站点识别回复完成、限额等状态；关掉的站点只按通用规则判断。</div>'+
      '<div class="form-group">'+SITE_RULES.map(function(r){
        return '<div class="set-row"><div class="set-main"><div class="set-label">'+esc(r.site)+'</div>'+
          '<div class="set-desc">'+esc(r.rule)+'</div></div>'+
          '<button class="switch '+(r.on?'on':'')+'" data-site-toggle="'+r.id+'" aria-label="'+esc(r.site)+'适配规则"></button></div>';
      }).join('')+'</div>'+
      '<div class="form-group" style="margin-top:12px"><div class="field"><label>添加站点</label>'+
      '<input class="f-input" id="site-new" type="text" placeholder="例如：example.com"></div></div>',
      '<button class="btn" data-modal-close>关闭</button><button class="btn btn-primary" id="site-add">添加规则</button>');
  }
  if(m.type==='attach'){
    var files = [['Stack 界面截图.png','2.4 MB','PNG'],['需求文档.pdf','1.1 MB','PDF'],
      ['导出数据-全部账号.json','860 KB','JSON'],['模型对比表.xlsx','312 KB','XLSX']];
    return modalShell('发送文件',
      '<div class="d-desc" style="margin-bottom:8px">选择文件发送给 '+esc(acc(state.activeId).name)+'</div>'+
      '<div class="form-group">'+files.map(function(f){
        return '<button class="file-row" data-send-file="'+esc(f[0])+'" data-file-size="'+f[1]+'" data-file-ext="'+f[2]+'">'+
          '<span class="dl-ic">'+f[2]+'</span><span class="radio-main"><span class="radio-name">'+esc(f[0])+'</span>'+
          '<div class="radio-sub">'+f[1]+'</div></span><span class="chev">'+ICON.chevR+'</span></button>';
      }).join('')+'</div>', '<button class="btn" data-modal-close>取消</button>');
  }
  if(m.type==='image'){
    var grads = ['linear-gradient(135deg,#f59e0b,#ef4444)','linear-gradient(135deg,#07c160,#0ea5e9)',
      'linear-gradient(135deg,#7c5cff,#ec4899)','linear-gradient(135deg,#111827,#4b5563)',
      'linear-gradient(135deg,#facc15,#22c55e)','linear-gradient(135deg,#38bdf8,#6366f1)'];
    return modalShell('发送图片',
      '<div class="d-desc" style="margin-bottom:12px">选择图片发送给 '+esc(acc(state.activeId).name)+'</div>'+
      '<div class="img-grid">'+grads.map(function(g){
        return '<button class="img-tile" data-send-image="'+esc(g)+'" style="background:'+g+'" aria-label="图片"></button>';
      }).join('')+'</div>', '<button class="btn" data-modal-close>取消</button>');
  }
  if(m.type==='voice'){
    var bars = '';
    for(var i=0;i<17;i++) bars += '<i style="animation-delay:'+(i*0.07)+'s"></i>';
    return modalShell('语音消息',
      '<div class="voice-wrap"><div class="voice-bars">'+bars+'</div>'+
      '<div class="voice-time" id="voice-time">0:00</div>'+
      '<div class="center-note">正在录音，点发送发给 '+esc(acc(state.activeId).name)+'</div></div>',
      '<button class="btn" data-modal-close>取消</button><button class="btn btn-primary" id="voice-send">发送语音</button>');
  }
  return '';
}

/* ---------------- command palette ---------------- */
function cmdItems(){
  var items = [];
  ACCOUNTS.forEach(function(a){
    items.push({group:'账号', id:'acc:'+a.id, name:a.name,
      sub:prov(a.prov).label+' · '+stateLabel(a)+(isOpen(a.id)?' · 页面已打开':''), avatar:a, kw:a.name+' '+prov(a.prov).label+' '+(a.email||'')});
  });
  var q = state.cmdQuery.trim().toLowerCase();
  if(q) items = items.filter(function(it){ return it.kw.toLowerCase().indexOf(q)>=0; });
  return items;
}
function cmdListHtml(){
  var items = cmdItems();
  if(!items.length) return '<div class="cmd-empty">没有匹配的账号或操作</div>';
  var h = '', lastGroup = '';
  items.forEach(function(it,i){
    if(it.group!==lastGroup){ h += '<div class="cmd-group-t">'+it.group+'</div>'; lastGroup = it.group; }
    h += '<button class="cmd-item '+(i===state.cmdIndex?'on':'')+'" data-cmd-item="'+esc(it.id)+'" data-cmd-idx="'+i+'">'+
      (it.avatar?plainAvatar(it.avatar):'<span class="cmd-ic">'+it.icon+'</span>')+
      '<span class="cmd-main"><span class="cmd-name">'+esc(it.name)+'</span>'+
      (it.sub?'<div class="cmd-sub">'+esc(it.sub)+'</div>':'')+'</span>'+
      (i===state.cmdIndex?'<kbd class="key">Enter</kbd>':'')+'</button>';
  });
  return h;
}
function cmdHtml(){
  return '<div class="cmd-scrim '+(state.cmd?'open':'')+(enterFlags.cmd?' enter':'')+'" id="cmd-scrim"><div class="cmd-box" role="dialog" aria-label="命令面板">'+
    '<div class="cmd-input-row">'+ICON.search+
      '<input id="cmd-input" type="text" placeholder="搜索账号…" value="'+esc(state.cmdQuery)+'" autocomplete="off">'+
      '<kbd class="key">Esc</kbd></div>'+
    '<div class="cmd-list" id="cmd-list">'+cmdListHtml()+'</div>'+
    '<div class="cmd-foot"><span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></div>'+
  '</div></div>';
}

/* ---------------- render ---------------- */
var scrollMemo = {};
var suppressScrollThumbUntil = 0;
var lastListKey = null;
/* overlay identity from the previous render: entrance animation and DOM
   preservation key off this, so switching inside an open popup never
   replays the open animation or rebuilds the popup shell */
var prevOverlay = {};
var enterFlags = {};
/* which panel owned the column last render, for the width slide */
var lastColKind = null;
var colAnimTimer = null;
function syncPreserved(id, old, fresh){
  old.className = fresh.className;
  if(id==='scrim'){
    old.querySelectorAll('[data-set-cat]').forEach(function(b){
      var f = fresh.querySelector('[data-set-cat="'+b.getAttribute('data-set-cat')+'"]');
      if(f) b.className = f.className;
    });
    var oh = old.querySelector('.set-head-main'), fh = fresh.querySelector('.set-head-main');
    if(oh && fh) oh.innerHTML = fh.innerHTML;
    var op = old.querySelector('.set-pane-inner'), fp = fresh.querySelector('.set-pane-inner');
    if(op && fp){ op.className = fp.className; op.innerHTML = fp.innerHTML; }
    var oi = old.querySelector('#set-search'), fi = fresh.querySelector('#set-search');
    if(oi && fi && document.activeElement!==oi) oi.value = fi.value;
    var oc = old.querySelector('#set-search-clear'), fc = fresh.querySelector('#set-search-clear');
    if(fc && !oc){ var box = old.querySelector('.set-search'); if(box) box.appendChild(fc); }
    else if(oc && !fc) oc.remove();
  } else if(id==='modal-scrim'){
    var om = old.querySelector('.modal'), fm = fresh.querySelector('.modal');
    if(om && fm) om.className = fm.className;
    var ot = old.querySelector('.modal-title'), ft = fresh.querySelector('.modal-title');
    if(ot && ft) ot.textContent = ft.textContent;
    var ob = old.querySelector('.modal-body'), fb = fresh.querySelector('.modal-body');
    if(ob && fb) ob.innerHTML = fb.innerHTML;
    var of = old.querySelector('.modal-foot'), ff = fresh.querySelector('.modal-foot');
    if(ff && of) of.innerHTML = ff.innerHTML;
    else if(ff && !of && om) om.appendChild(ff);
    else if(of && !ff) of.remove();
  } else if(id==='cmd-scrim'){
    var ol = old.querySelector('#cmd-list'), fl = fresh.querySelector('#cmd-list');
    if(ol && fl) ol.innerHTML = fl.innerHTML;
  } else if(id==='todo-panel' || id==='dl-panel' || id==='logs-panel'){
    old.innerHTML = fresh.innerHTML;
  }
  /* plus-menu is static: keep the preserved node untouched */
}
var renderLoopWindowStart = 0, renderLoopCount = 0, renderLoopLogAt = 0;
function render(){
  (window as any).__stackRenderCount = ((window as any).__stackRenderCount||0) + 1;
  /* 循环诊断：1 秒内 render 超 30 次落一条日志（10 秒节流），
     下次真机卡死看日志直接定性是不是 render 循环、哪个 view。 */
  var nowMs = Date.now();
  if(nowMs - renderLoopWindowStart > 1000){ renderLoopWindowStart = nowMs; renderLoopCount = 0; }
  if(++renderLoopCount > 30 && IS_TAURI && nowMs - renderLoopLogAt > 10000){
    renderLoopLogAt = nowMs;
    invoke('record_client_diagnostic_log', {level:'warn', category:'scroll',
      message:'render loop? rendersIn1s='+renderLoopCount+' view='+state.view+
        ' panel='+(state.panel||'-')+' modal='+(state.modal?state.modal.type:'-')+
        ' mainRenders='+((window as any).__stackMainRenderCount||0)+
        ' broadcasts='+((window as any).__stackSnapshotCount||0)
    }).catch(function(){});
  }
  closeDd(); closeCtx();
  var prevColKind = lastColKind, prevColW = state.listW;
  /* programmatic scroll restores below shouldn't flash the floating thumb */
  suppressScrollThumbUntil = Date.now() + 160;
  var app = spaceById('stackspace-app');
  /* FLIP: remember online-row positions so a stack reorder slides smoothly */
  var flipFrom = null;
  if(lastListKey==='online' && state.view==='chats' && state.filter==='online' && !state.exited
     && !SETTINGS.reduceMotion
     && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)){
    flipFrom = {};
    app.querySelectorAll('#list-scroll [data-row]').forEach(function(el){
      flipFrom[el.getAttribute('data-row')] = el.getBoundingClientRect().top;
    });
    if(!Object.keys(flipFrom).length) flipFrom = null;
  }
  app.querySelectorAll('[data-scroll]').forEach(function(el){
    scrollMemo[el.getAttribute('data-scroll')] = el.scrollTop;
  });
  app.setAttribute('data-theme', state.theme);
  app.setAttribute('data-density', SETTINGS.density);
  app.setAttribute('data-font', SETTINGS.fontSize);
  app.classList.toggle('reduce-motion', !!SETTINGS.reduceMotion);
  app.classList.toggle('perf', !!SETTINGS.perfMode);
  app.style.setProperty('--glass-blur', SETTINGS.glassBlur+'px');
  if(!FLOAT_MODE){
    syncListW(); /* column takes the current panel's remembered width */
    app.style.setProperty('--list-w', state.listW+'px');
  }
  /* 界面缩放走真 set_ui_zoom，不再自 zoom 展示框 */
  app.classList.toggle('stage-open', !!state.stageOpen);
  app.style.removeProperty('--accent');
  var focusMemo = null, ae = document.activeElement;
  if(ae && ae.id && ['composer','search','todo-input','todo-edit','note-title','note-body'].indexOf(ae.id)>=0){
    focusMemo = {id:ae.id, start:ae.selectionStart, end:ae.selectionEnd};
  }

  if(state.exited){
    lastListKey = null;
    lastColKind = null;
    app.innerHTML = '<div class="exited"><span class="logo"><img src="data:image/webp;base64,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YWNrZXQgYmVnaW49Iu+7vyIgaWQ9Ilc1TTBNcENlaGlIenJlU3pOVGN6a2M5ZCI/Pjx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iPjxyZGY6UkRGIHhtbG5zOnJkZj0iaHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4LW5zIyI+PHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6aXB0Y0V4dD0iaHR0cDovL2lwdGMub3JnL3N0ZC9JcHRjNHhtcEV4dC8yMDA4LTAyLTI5LyIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiBpcHRjRXh0OkRpZ2l0YWxTb3VyY2VUeXBlPSJodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhIj48ZGM6cHVibGlzaGVyPjxyZGY6QmFnPjxyZGY6bGk+TWV0YTwvcmRmOmxpPjwvcmRmOkJhZz48L2RjOnB1Ymxpc2hlcj48L3JkZjpEZXNjcmlwdGlvbj48L3JkZjpSREY+PC94OnhtcG1ldGE+PD94cGFja2V0IGVuZD0idyI/PgBDMlBBqEkAAAAASadqdW1iAAAAHmp1bWRjMnBhABEAEIAAAKoAOJtxA2MycGEAAABJgWp1bWIAAABHanVtZGMybWEAEQAQgAAAqgA4m3EDdXJuOmMycGE6YzIyMGE2ZjctMTUzNC0wMGNhLTEwZDItNDBhMjZmM2Y3NDVlAAAAQ1dqdW1iAAAAKGp1bWRjMmNzABEAEIAAAKoAOJtxA2MycGEuc2lnbmF0dXJlAAAAQydjYm9y0oRZAq2iASYYIVkCpTCCAqEwggJGoAMCAQICBiAmEAICAjAKBggqhkjOPQQDAjCBmDELMAkGA1UEBhMCVVMxEzARBgNVBAgMCkNhbGlmb3JuaWExEzARBgNVBAcMCk1lbmxvIFBhcmsxDTALBgNVBAoMBE1ldGExJzAlBgNVBAsMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczEnMCUGA1UEAwweTWV0YSBNZWRpYSBQcm9jZXNzaW5nIFNlcnZpY2VzMB4XDTI2MTAwMjIyMDE1M1oXDTI3MTAwMjIyMDE1M1owgZgxCzAJBgNVBAYTAlVTMRMwEQYDVQQIDApDYWxpZm9ybmlhMRMwEQYDVQQHDApNZW5sbyBQYXJrMQ0wCwYDVQQKDARNZXRhMScwJQYDVQQLDB5NZXRhIE1lZGlhIFByb2Nlc3NpbmcgU2VydmljZXMxJzAlBgNVBAMMHk1ldGEgTWVkaWEgUHJvY2Vzc2luZyBTZXJ2aWNlczBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABNPRAskrz3iabof7IGzDEwHc/u61T2V4pOdbBHX/8J1o5LiwkoYzzdn3Ojs8i1vmqTSiZutuD6lngZ57wcSTscijejB4MAwGA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgeAMBgGA1UdJQEB/wQOMAwGCisGAQQBg+heAgEwHQYDVR0OBBYEFE/POlANOnzO2taFd+PGbK4FH8EDMB8GA1UdIwQYMBaAFLIO9X0ZXN2Gle+mMsAmzIEIVk77MAoGCCqGSM49BAMCA0kAMEYCIQCOa9+GoraiwC9jBRC+Pd6UjwB3UtxXzYciKd123N6/wgIhAOjUUJFBtWeDOknELfSn0uoZRz8ZG8YWMJXXvsWDmF25omNwYWRZQBoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABkcGFkMkIAAPZYQJFdRd3pEy8RWwSSZGpiStUpFEYmiaN4e0RLAARVbqH8AQJwnFzyO3C/Hytouk1kxkTGU0NOmLxYtzl3/g+o8VoAAAIpanVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAfpjYm9ypmppbnN0YW5jZUlEeCQ2MTJiYWEyZC1mYzUyLTc1YjgtMTQ5Mi00YzkwMzVjOGE0ZTB0Y2xhaW1fZ2VuZXJhdG9yX2luZm+iZG5hbWV1TWV0YSBNZWRpYSBGb3VuZGF0aW9ua3NwZWNWZXJzaW9uZTIuNC4wcmNyZWF0ZWRfYXNzZXJ0aW9uc4KiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIG50tXmKzgCjxbVcslnomLda//OFokXanhq4HExr+DnKomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIFVOjjhgsrYKP6l+8Mc+oSS5k83DuF5N3ej4YEZpsjh4c2dhdGhlcmVkX2Fzc2VydGlvbnOBomN1cmx4R3NlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhZGhhc2hYIPp83mHmSTEunNupWlKRnovTASMgB5Qii1KVPQaVht28aXNpZ25hdHVyZXgZc2VsZiNqdW1iZj1jMnBhLnNpZ25hdHVyZWNhbGdmc2hhMjU2AAADsmp1bWIAAAApanVtZGMyYXMAEQAQgAAAqgA4m3EDYzJwYS5hc3NlcnRpb25zAAAAAa5qdW1iAAAAXmp1bWRqc29uABEAEIAAAKoAOJtxE2NvbS5tZXRhLmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlLm1ldGFkYXRhAAAAABhjMnNoNdhr/SFzOGTvmkNL/QMO0QAAAUhqc29ueyJAY29udGV4dCI6eyJAdm9jYWIiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiIsIm1ldGEiOiJ0YWc6bWV0YS5jb20sMjAyNjpjMnBhOmdlbmVyYXRlZC1tZWRpYS1wcm92ZW5hbmNlOiJ9LCJAdHlwZSI6Im1ldGE6R2VuZXJhdGVkTWVkaWFQcm92ZW5hbmNlIiwibWV0YTpwcm92ZW5hbmNlVXJuIjoidXJuOnV1aWQ6MDJhOGZiN2MtM2FjZi00N2YxLTg5MGEtMTY4NmRkMzk5OWYxIiwibWV0YTpzY2hlbWEiOiJjb20ubWV0YS5nZW5lcmF0ZWQtbWVkaWEtcHJvdmVuYW5jZSIsIm1ldGE6c2NoZW1hVmVyc2lvbiI6MX0AAAC0anVtYgAAAEBqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmhhc2guZGF0YQAAAAAYYzJzaC1QbggZ5Fc3wOQkhWzAkgUAAABsY2JvcqRqZXhjbHVzaW9uc4GiZXN0YXJ0GYCYZmxlbmd0aBlJp2NhbGdmc2hhMjU2ZGhhc2hYIOpJb1cczHdSjz8GSYF88H2BmItW3ykhoi17SFVHb98gY3BhZEwAAAAAAAAAAAAAAAAAAAEfanVtYgAAAEFqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmFjdGlvbnMudjIAAAAAGGMyc2h7hdpFgPUTx+fiLu+hNJCpAAAA1mNib3KiZ2FjdGlvbnOBpGZhY3Rpb25sYzJwYS5jcmVhdGVkcWRpZ2l0YWxTb3VyY2VUeXBleEZodHRwOi8vY3YuaXB0Yy5vcmcvbmV3c2NvZGVzL2RpZ2l0YWxzb3VyY2V0eXBlL3RyYWluZWRBbGdvcml0aG1pY01lZGlhbXNvZnR3YXJlQWdlbnSiZG5hbWVnTWV0YSBBSWd2ZXJzaW9uYTFkd2hlbsB0MjAyNi0xMi0yNlQxNTowMTowMFpyYWxsQWN0aW9uc0luY2x1ZGVk9QA=" alt="Stack"></span>'+
      '<h2>已退出 Stack</h2><div class="d-desc">全部账号的登录态已保存在本机</div>'+
      '<button class="btn btn-primary" id="reopen-btn">重新打开</button></div>';
    spaceById('reopen-btn').addEventListener('click', function(){
      state.exited = false; render(); toast('欢迎回来');
    });
    return;
  }

  var modalKey = state.modal ? state.modal.type+':'+(state.modal.id||'') : '';
  var lpKind = FLOAT_MODE ? null : leftPanelKind();
  /* switch motion: snapshot indicator positions before the rebuild so
     pills/thumbs can FLIP-slide to their new spots afterwards.
     减少动态效果（设置或系统）时 motionOk=false，全部直接落位。 */
  var motionOk = !SETTINGS.reduceMotion
    && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var indFrom = captureIndicators(app);
  var viewOrder = {chats:0, contacts:1, pools:2};
  var railIds = railFilters().map(function(p){ return p.id; });
  var filterChanged = prevOverlay.filter!=null && prevOverlay.filter!==state.filter;
  var listReturn = !!(!lpKind && prevOverlay.leftPanel && state.view==='chats');
  enterFlags = {
    settings: !!(state.settings && !prevOverlay.settings),
    modal: !!(modalKey && modalKey!==prevOverlay.modalKey),
    cmd: !!(state.cmd && !prevOverlay.cmd),
    panel: !!(state.panel && state.panel!==prevOverlay.panel),
    plus: !!(state.plus && !prevOverlay.plus),
    drawer: !!(state.drawer && !prevOverlay.drawer),
    leftPanel: !!(lpKind && lpKind!==prevOverlay.leftPanel),
    listReturn: listReturn,
    view: state.view!==prevOverlay.view,
    chat: state.view==='chats' && (prevOverlay.view!=='chats' || state.activeId!==prevOverlay.activeId),
    prevView: state.view!==prevOverlay.view ? prevOverlay.view : null,
    viewDir: prevOverlay.view==null ? 1
      : (viewOrder[state.view]>viewOrder[prevOverlay.view] ? 1 : -1),
    railSwitch: !!(state.view==='chats' && prevOverlay.view!=null
      && (filterChanged || prevOverlay.view!=='chats')),
    listEnter: !!(state.view==='chats' && !lpKind && prevOverlay.view!=null
      && (filterChanged || prevOverlay.view!=='chats') && !listReturn),
    listDir: filterChanged
      ? (railIds.indexOf(state.filter)>railIds.indexOf(prevOverlay.filter) ? 1 : -1)
      : -1,
    chatSwitched: !!(state.view==='chats' && prevOverlay.view==='chats'
      && state.activeId!==prevOverlay.activeId),
    themeSwitch: !!(prevOverlay.themeMode!=null && prevOverlay.themeMode!==state.themeMode),
    panelSwitch: state.panel && state.panel!==prevOverlay.panel ? state.panel : null,
    drawerSwitch: !!(state.drawer && !prevOverlay.drawer),
    modalTab: !!(modalKey && modalKey===prevOverlay.modalKey
      && (state.modal.tab||'')!==(prevOverlay.modalTab||''))
  };
  var preserved = {};
  function capture(id, keep){
    if(!keep) return;
    var el = spaceById(id);
    if(el){ preserved[id] = el; el.remove(); }
  }
  capture('scrim', state.settings && prevOverlay.settings);
  capture('modal-scrim', modalKey && modalKey===prevOverlay.modalKey);
  capture('cmd-scrim', state.cmd && prevOverlay.cmd);
  capture('todo-panel', (state.panel==='todo'||state.panel==='notes') && state.panel===prevOverlay.panel);
  capture('dl-panel', state.panel==='dl' && prevOverlay.panel==='dl');
  capture('logs-panel', state.panel==='logs' && prevOverlay.panel==='logs');
  capture('plus-menu', state.plus && prevOverlay.plus);
  prevOverlay = {settings:state.settings, modalKey:modalKey, cmd:state.cmd,
    panel:state.panel, plus:state.plus, drawer:state.drawer,
    leftPanel:lpKind, view:state.view, activeId:state.activeId,
    filter:state.filter, themeMode:state.themeMode,
    modalTab:state.modal ? (state.modal.tab||'') : ''};

  if(FLOAT_MODE){
    state.settings = false; state.plus = false;
    var floatTitle = '待办 · 笔记', floatSub = '', floatBody = '';
    if(FLOAT_KIND==='notes'){
      state.panel = 'todo'; state.cmd = false; state.drawer = false;
      var fa = acc(state.activeId);
      floatSub = fa && fa.name ? fa.name : '';
      floatBody = todoPanelHtml();
    } else if(FLOAT_KIND==='downloads'){
      state.panel = 'dl'; state.cmd = false; state.drawer = false;
      floatTitle = '下载管理';
      floatSub = DOWNLOADS.length ? DOWNLOADS.length+' 项' : '';
      floatBody = dlPanelHtml();
    } else if(FLOAT_KIND==='command'){
      state.panel = null; state.cmd = true; state.drawer = false;
      floatTitle = '命令面板';
      floatBody = cmdHtml();
    } else if(FLOAT_KIND==='logs'){
      state.panel = 'logs'; state.cmd = false; state.drawer = false;
      floatTitle = '日志';
      floatSub = 'diagnostics.log';
      floatBody = logPanelHtml();
    } else if(FLOAT_KIND==='drawer'){
      state.panel = null; state.cmd = false; state.drawer = true;
      var da = ACCOUNTS.filter(function(a){ return a.id===drawerTargetId; })[0] || null;
      floatTitle = da && da.prov==='group' ? '群聊设置' : '账号详情';
      floatSub = da ? da.name : '';
      floatBody = da ? drawerHtml(da)
        : '<div class="empty-state"><div class="empty-t">账号不存在</div>'+
          '<div class="empty-s">这个账号可能已被移除</div></div>';
    }
    app.innerHTML =
      '<div class="float-titlebar" data-float-drag="1">'+
        '<span class="float-title">'+esc(floatTitle)+'</span>'+
        (floatSub ? '<span class="float-session" title="'+esc(floatSub)+'">'+esc(floatSub)+'</span>' : '')+
        '<span class="float-titlebar-spacer"></span>'+
        '<button class="float-close" data-float-win-action="close" title="关闭" aria-label="关闭">'+
          '<svg viewBox="0 0 12 12"><line x1="2.5" y1="2.5" x2="9.5" y2="9.5"/><line x1="9.5" y1="2.5" x2="2.5" y2="9.5"/></svg></button>'+
      '</div>'+
      floatBody+modalHtml()+
      '<div class="toast" id="toast"></div>';
    Object.keys(preserved).forEach(function(id){
      var fresh = spaceById(id), old = preserved[id];
      if(!fresh) return;
      fresh.parentNode.replaceChild(old, fresh);
      syncPreserved(id, old, fresh);
    });
    app.querySelectorAll('[data-scroll]').forEach(function(el){
      var k = el.getAttribute('data-scroll');
      if(scrollMemo[k]!=null) el.scrollTop = scrollMemo[k];
    });
    bind();
    positionIndicators(indFrom, motionOk);
    if(focusMemo){
      var ffe = spaceById(focusMemo.id);
      if(ffe){ ffe.focus(); try{ ffe.setSelectionRange(focusMemo.start, focusMemo.end); }catch(e){} }
    }
    if(FLOAT_KIND==='command'){
      var ci2 = spaceById('cmd-input');
      if(ci2 && document.activeElement!==ci2){
        ci2.focus(); ci2.setSelectionRange(ci2.value.length, ci2.value.length);
      }
    }
    scrollLogsBottom();
    adapterAfterRender();
    return;
  }
  /* in chats the panel replaces the list column; on the contacts /
     pools pages it takes the same left slot beside the page */
  var main;
  if(state.view==='contacts') main = railHtml()+(lpKind?listColHtml()+resizerHtml():'')+contactsHtml();
  else if(state.view==='pools') main = railHtml()+(lpKind?listColHtml()+resizerHtml():'')+poolsHtml();
  else main = railHtml()+listColHtml()+resizerHtml()+stageHtml();

  app.innerHTML = topbarHtml()+
    '<div class="cols">'+main+'</div>'+
    plusMenuHtml()+
    settingsHtml()+modalHtml()+cmdHtml()+
    '<div class="toast" id="toast"></div>';
  Object.keys(preserved).forEach(function(id){
    var fresh = spaceById(id), old = preserved[id];
    if(!fresh) return;
    fresh.parentNode.replaceChild(old, fresh);
    syncPreserved(id, old, fresh);
  });

  app.querySelectorAll('[data-scroll]').forEach(function(el){
    var k = el.getAttribute('data-scroll');
    if(scrollMemo[k]!=null) el.scrollTop = scrollMemo[k];
  });
  var cs = spaceById('chat-scroll');
  if(cs) cs.scrollTop = cs.scrollHeight;
  /* memory stretch: a different panel now owns the column, so slide
     it from the previous panel's width to this panel's remembered
     width instead of snapping (inline width, since --list-w already
     holds the target; cleared once the slide lands). The真 WebView
     geometry follows the moving stage via adapterGeometryBurst. */
  var colEl = app.querySelector('.listcol');
  var newColKind = (state.view==='chats' || lpKind) ? colKind() : null;
  if(colEl && prevColKind && newColKind && prevColKind!==newColKind
     && Math.abs(state.listW-prevColW)>=2 && window.innerWidth>820
     && !SETTINGS.reduceMotion
     && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)){
    colEl.style.width = prevColW+'px';
    colEl.style.flexBasis = prevColW+'px';
    void colEl.offsetWidth;
    colEl.classList.add('col-anim');
    colEl.style.width = state.listW+'px';
    colEl.style.flexBasis = state.listW+'px';
    clearTimeout(colAnimTimer);
    colAnimTimer = setTimeout(function(){
      colEl.classList.remove('col-anim');
      colEl.style.width = '';
      colEl.style.flexBasis = '';
      adapterGeometryBurst(80);
    }, 420);
    adapterGeometryBurst(460);
  }
  lastColKind = newColKind;
  bind();
  positionIndicators(indFrom, motionOk);
  if(flipFrom){
    app.querySelectorAll('#list-scroll [data-row]').forEach(function(el){
      var oldTop = flipFrom[el.getAttribute('data-row')];
      if(oldTop==null) return;
      var delta = oldTop - el.getBoundingClientRect().top;
      if(Math.abs(delta) < 2) return;
      el.classList.add('flip-moving');
      el.style.transition = 'none';
      el.style.transform = 'translateY('+delta+'px)';
      void el.getBoundingClientRect();
      el.style.transition = 'transform .48s cubic-bezier(.32,.9,.25,1),background-color .3s,box-shadow .3s';
      el.style.transform = '';
      setTimeout(function(){
        el.classList.remove('flip-moving');
        el.style.transition = '';
        el.style.transform = '';
      }, 540);
    });
  }
  lastListKey = (state.view==='chats' && state.filter==='online') ? 'online' : null;
  if(focusMemo){
    var fe = spaceById(focusMemo.id);
    if(fe){ fe.focus(); try{ fe.setSelectionRange(focusMemo.start, focusMemo.end); }catch(e){} }
  }
  if(state.settings && state.setQuery){
    var si = spaceById('set-search');
    if(si && document.activeElement!==si){ si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
  }
  if(state.cmd){
    var ci = spaceById('cmd-input');
    if(ci && document.activeElement!==ci){ ci.focus(); ci.setSelectionRange(ci.value.length, ci.value.length); }
  }
  scrollLogsBottom();
  adapterAfterRender();
}
/* ---- switch motion: indicator FLIP across the wholesale re-render ----
   captureIndicators() snapshots pill/thumb geometry from the outgoing
   DOM; positionIndicators() places the fresh ones at their targets and
   inverts the delta as a transform, so the CSS transition slides them
   from where they were. No snapshot (first paint, reopen) = snap. */
function captureIndicators(app){
  function pill(id){
    var el = spaceById(id);
    if(!el || !el.classList.contains('ready')) return null;
    var r = el.getBoundingClientRect();
    if(!r.width) return null;
    return {left:r.left, top:r.top, width:r.width, height:r.height,
      visible:!el.classList.contains('off'), at:el.dataset.at||''};
  }
  function onBtn(sel){
    var b = app.querySelector(sel);
    return b ? {left:b.offsetLeft, width:b.offsetWidth} : null;
  }
  var segs = {};
  app.querySelectorAll('.seg[data-seg]').forEach(function(seg){
    var b = seg.querySelector('button.on');
    if(b) segs[seg.getAttribute('data-seg')] = {left:b.offsetLeft, width:b.offsetWidth};
  });
  var mt = onBtn('.modal-tabs button.on');
  if(mt){
    var btns = app.querySelectorAll('.modal-tabs button');
    for(var i=0;i<btns.length;i++) if(btns[i].classList.contains('on')) mt.idx = i;
  }
  return {__flip:true, rail:pill('rail-pill'), tb:pill('tb-pill'),
    theme:onBtn('.theme-seg button.on'), modalTabs:mt, segs:segs};
}
function placeThumb(th, left, width, prev, motionOk){
  if(!th) return;
  var moved = prev && (Math.abs(prev.left-left)>1
    || (width!=null && Math.abs(prev.width-width)>1));
  if(prev && motionOk && moved){
    th.style.transition = 'none';
    th.style.left = prev.left+'px';
    if(width!=null) th.style.width = prev.width+'px';
    void th.offsetWidth;
    th.style.transition = '';
    th.style.left = left+'px';
    if(width!=null) th.style.width = width+'px';
  } else if(prev){
    /* same spot (or reduced motion): land without replaying a slide */
    th.style.transition = 'none';
    th.style.left = left+'px';
    if(width!=null) th.style.width = width+'px';
    void th.offsetWidth;
    th.style.transition = '';
  } else {
    th.style.left = left+'px';
    if(width!=null) th.style.width = width+'px';
  }
}
function positionSegThumbs(from, motionOk){
  /* no snapshot = in-place toggle (seg click, resize): just set the
     target and let the thumb's own transition slide it there */
  var flip = !!(from && from.__flip);
  var tt = spaceById('tthumb');
  var on = spaceQuery('.theme-seg button.on');
  if(tt && on){
    var tx = on.offsetLeft-2;
    if(flip && from.theme && motionOk && Math.abs(from.theme.left-on.offsetLeft)>1){
      tt.style.transition = 'none';
      tt.style.transform = 'translateX('+(from.theme.left-2)+'px)';
      void tt.offsetWidth;
      tt.style.transition = '';
      tt.style.transform = 'translateX('+tx+'px)';
    } else if(flip){
      tt.style.transition = 'none';
      tt.style.transform = 'translateX('+tx+'px)';
      void tt.offsetWidth;
      tt.style.transition = '';
    } else {
      tt.style.transform = 'translateX('+tx+'px)';
    }
  }
  spaceQueryAll('.seg').forEach(function(seg){
    var b = seg.querySelector('button.on'), th = seg.querySelector('.sthumb');
    if(b && th) placeThumb(th, b.offsetLeft, b.offsetWidth,
      flip ? from.segs[seg.getAttribute('data-seg')] : null, motionOk);
  });
  var mtb = spaceQuery('.modal-tabs button.on');
  var mth = spaceQuery('.modal-tabs .mthumb');
  if(mtb && mth) placeThumb(mth, mtb.offsetLeft, mtb.offsetWidth,
    flip ? from.modalTabs : null, motionOk);
}
function placePill(pill, target, fallback, from, motionOk){
  if(!pill) return;
  var btn = target || fallback;
  if(!btn){ pill.classList.remove('ready'); pill.classList.add('off'); return; }
  pill.dataset.at = btn.getAttribute('data-filter')
    || btn.getAttribute('data-view') || '';
  pill.style.left = btn.offsetLeft+'px';
  pill.style.top = btn.offsetTop+'px';
  pill.style.width = btn.offsetWidth+'px';
  pill.style.height = btn.offsetHeight+'px';
  var show = !!target;
  if(!from || !motionOk){
    pill.style.transition = 'none';
    pill.style.transform = '';
    pill.classList.toggle('ready', show);
    pill.classList.toggle('off', !show);
    void pill.offsetWidth;
    pill.style.transition = '';
    return;
  }
  var r = pill.getBoundingClientRect();
  var dx = from.left-r.left, dy = from.top-r.top;
  var sx = r.width ? from.width/r.width : 1;
  var sy = r.height ? from.height/r.height : 1;
  pill.style.transition = 'none';
  pill.style.transformOrigin = '0 0';
  pill.style.transform = 'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
  pill.classList.toggle('ready', from.visible);
  pill.classList.toggle('off', !from.visible);
  void pill.offsetWidth;
  pill.style.transition = '';
  if(show){
    pill.style.transform = '';
  } else {
    pill.style.transformOrigin = 'center';
    pill.style.transform = 'scale(.92)';
  }
  pill.classList.toggle('ready', show);
  pill.classList.toggle('off', !show);
}
function positionIndicators(from, motionOk){
  positionSegThumbs(from, motionOk);
  var railOn = spaceQuery('.rail-btn.on');
  /* off-state pills stay parked on their last button (invisible), so
     coming back FLIPs from there instead of snapping in */
  var railFallback = !railOn
    ? spaceQuery('[data-filter="'+state.filter+'"]') : null;
  placePill(spaceById('rail-pill'), railOn, railFallback,
    from && from.rail, motionOk);
  /* 黑胶囊只管通讯录/代理池；日志 chip 保持原黑底选中态，不进胶囊 */
  var tbOn = spaceQuery('.tb-chip[data-view].on');
  var tbFallback = !tbOn && from && from.tb && from.tb.at
    ? spaceQuery('[data-view="'+from.tb.at+'"]') : null;
  placePill(spaceById('tb-pill'), tbOn, tbFallback,
    from && from.tb, motionOk);
  /* modal tab switch: body slides in from the tab's side */
  if(enterFlags.modalTab && motionOk){
    var mb = spaceQuery('#modal-scrim .modal-body');
    var btns = spaceQueryAll('.modal-tabs button');
    var idx = 0;
    for(var i=0;i<btns.length;i++) if(btns[i].classList.contains('on')) idx = i;
    if(mb){
      mb.style.setProperty('--dir',
        from && from.modalTabs && idx<from.modalTabs.idx ? -1 : 1);
      mb.classList.remove('tab-enter');
      void mb.offsetWidth;
      mb.classList.add('tab-enter');
    }
  }
}
/* pills track their buttons across window resizes (breakpoint jumps) */
function repositionPills(){
  [['rail-pill','.rail-btn.on','data-filter'],
   ['tb-pill','.tb-chip[data-view].on','data-view']].forEach(function(cfg){
    var pill = spaceById(cfg[0]);
    if(!pill || !pill.classList.contains('ready')) return;
    var btn = spaceQuery(cfg[1])
      || (pill.dataset.at
        ? spaceQuery('['+cfg[2]+'="'+pill.dataset.at+'"]') : null);
    if(!btn) return;
    pill.style.transition = 'none';
    pill.style.transform = '';
    pill.style.left = btn.offsetLeft+'px';
    pill.style.top = btn.offsetTop+'px';
    pill.style.width = btn.offsetWidth+'px';
    pill.style.height = btn.offsetHeight+'px';
    void pill.offsetWidth;
    pill.style.transition = '';
  });
}
var toastTimer = null, toastAction = null;
function toast(msg, actionLabel, fn){
  var t = spaceById('toast');
  if(!t) return;
  toastAction = fn||null;
  t.innerHTML = '<span>'+esc(msg)+'</span>'+(actionLabel?'<button id="toast-act">'+esc(actionLabel)+'</button>':'');
  t.classList.add('show');
  var b = spaceById('toast-act');
  if(b) b.addEventListener('click', function(){
    t.classList.remove('show'); if(toastAction) toastAction();
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.classList.remove('show'); }, actionLabel?4200:2100);
}

/* ---------------- actions ---------------- */
var loadingTimer = null;
function setStageLoading(id){
  state.loadingId = id;
  if(loadingTimer){ clearTimeout(loadingTimer); loadingTimer = null; }
  if(id){
    /* 安全兜底：后端异常不回时最长 15 秒自动撤加载层 */
    loadingTimer = setTimeout(function(){
      if(state.loadingId===id){ state.loadingId = null; render(); }
    }, 15000);
  }
}
function clearStageLoading(id, minMs, startedAt){
  var wait = Math.max(0, (minMs||0) - (Date.now() - (startedAt||0)));
  setTimeout(function(){
    if(state.loadingId===id){ setStageLoading(null); render(); }
  }, wait);
}
function openChat(id){
  var firstOpen = !isOpen(id);
  var opened = adapterOpenChat(id);
  if(firstOpen && !opened){
    /* 预览/群聊无真 WebView：短暂演示加载层 */
    setStageLoading(id);
    clearStageLoading(id, 900, Date.now());
  }
  if(!isOpen(id)){ state.openIds.push(id); joinOnlineList(acc(id));
    /* unread that arrived while closed: front on first open; clicking an
       already-open unread row only clears the badge, slot unchanged */
    if(firstOpen && acc(id).unread>0) moveOnlineToFront(acc(id)); }
  state.activeId = id;
  state.view = 'chats';
  state.stageOpen = true;
  state.drawer = false;
  acc(id).unread = 0;
  state.panel = null; state.plus = false;
  render();
  return opened;
}
function closeSession(id){
  if(adapterCloseSession(id)) return;
  var idx = state.openIds.indexOf(id);
  if(idx<0) return;
  var a = acc(id);
  /* direct close, no confirmation — a replying row already shows 正在回复… */
  if(genTimers[id]){ clearTimeout(genTimers[id]); delete genTimers[id]; }
  state.generating[id] = false;
  state.drafts[id] = '';
  state.openIds.splice(idx,1);
  if(state.activeId===id){
    var next = state.openIds[idx] || state.openIds[idx-1] || null;
    state.activeId = next;
    state.drawer = false;
    if(!next) state.stageOpen = false;
    else acc(next).unread = 0;
  }
  render();
  toast('已关闭「'+a.name+'」，页面已释放，账号还在');
}
var genTimers = {};
function openAccountModal(id, tab){
  state.modal = {type:'account', id:id, tab:tab||'basic', proxyPick:acc(id).proxy||'direct'};
  state.panel = null; render();
}
/* local port entry: add-node modal prefilled with 127.0.0.1:7890 */
function openLocalNodeModal(proto){
  var p = proto==='HTTP' ? 'HTTP' : 'SOCKS5';
  state.modal = {type:'node', local:true, proto:p,
    nameVal:'本地端口', hostVal:'127.0.0.1', portVal:'7890',
    linkVal:p.toLowerCase()+'://127.0.0.1:7890', tzVal:'Asia/Shanghai', bypassVal:true};
  resolveLocalIntoStatus(state.modal, p, '127.0.0.1', 7890, state.modal.linkVal,
    '已解析本地端口：'+p+' · 127.0.0.1:7890', '，保存后在代理池显示。');
  state.panel = null; render();
}
function confirmModal(title, body, okText, danger, fn){
  state.modal = {type:'confirm', title:title, body:body, okText:okText, danger:danger, fn:fn};
  render();
}
function removeAccount(id){
  if(adapterRemoveAccount(id)) return;
  var idx = -1;
  ACCOUNTS.forEach(function(a,i){ if(a.id===id) idx=i; });
  if(idx<0) return;
  var removed = ACCOUNTS.splice(idx,1)[0];
  var chat = CHATS[id]; delete CHATS[id];
  ACCOUNTS.forEach(function(a){
    if(a.members) a.members = a.members.filter(function(m){return m!==id;});
  });
  state.openIds = state.openIds.filter(function(x){ return x!==id; });
  if(genTimers[id]){ clearTimeout(genTimers[id]); delete genTimers[id]; }
  state.generating[id] = false;
  if(state.activeId===id){
    state.activeId = ACCOUNTS.length ? ACCOUNTS[Math.min(idx,ACCOUNTS.length-1)].id : null;
    if(!state.activeId) state.stageOpen = false;
  }
  state.modal = null; state.drawer = false;
  render();
  toast((removed.prov==='group'?'已解散「':'已移除「')+removed.name+'」','撤销',function(){
    ACCOUNTS.splice(Math.min(idx,ACCOUNTS.length),0,removed);
    if(chat) CHATS[id] = chat;
    state.activeId = id;
    if(!isOpen(id)) state.openIds.push(id);
    render();
  });
}
function askRemoveAccount(id){
  var a = acc(id);
  confirmModal(a.prov==='group'?'解散群聊':'移除账号',
    a.prov==='group' ? '解散「'+a.name+'」后，群聊记录会被删除，成员账号本身不受影响。'
      : '移除「'+a.name+'」会删除本机的隔离空间与登录态，之后需要重新登录才能恢复。',
    a.prov==='group'?'解散':'移除', true, function(){ removeAccount(id); });
}
function testNodes(ids, doneMsg){
  if(adapterTestNodes(ids, doneMsg)) return;
  var all = !ids;
  if(all && state.testingAll) return;
  var targets = NODES.filter(function(n){
    return (all || ids.indexOf(n.id)>=0) && nodeEnabled(n) && !state.testingIds[n.id];
  });
  if(!targets.length) return;
  targets.forEach(function(n){ state.testingIds[n.id] = true; });
  if(all) state.testingAll = true;
  render();
  setTimeout(function(){
    targets.forEach(function(n){
      delete state.testingIds[n.id];
      if(NODES.indexOf(n)<0 || !nodeEnabled(n)) return;
      if(n.state==='offline' && Math.random()<0.7){ n.latency = null; return; }
      var base = {HK:42,TW:58,JP:88,SG:112,KR:76,US:164,DE:208,UK:196,FR:188,NL:184,AU:142,CA:172,IN:96,'家':18,'本地':3}[n.region]||90;
      n.latency = Math.max(12, Math.round(base + (Math.random()*44-18)));
      n.state = n.latency>150?'slow':'online';
    });
    if(all) state.testingAll = false;
    /* only accounts bound to a pool's 自动最优 follow the fastest node;
       a manually picked single node stays put. Scoped to the pools the
       tested nodes belong to, so one node's test reports on its pool only */
    var touchedPools = {};
    targets.forEach(function(n){ touchedPools[poolIdOf(n)] = true; });
    var switched = '';
    poolList().forEach(function(pl){
      if(!touchedPools[pl.id] || !poolAutoSelect(pl.id)) return;
      var best = bestNodeInPool(pl.id);
      if(!best) return;
      var moved = ACCOUNTS.filter(function(a){
        return a.proxy==='auto:'+pl.id;
      }).length;
      if(moved) switched += '，'+moved+' 个自动最优账号现走「'+best.name+'」（'+best.latency+' ms）';
    });
    render();
    toast((doneMsg||'测速完成')+switched);
  }, 850);
}
function runPaletteCmd(id){
  state.cmdQuery = ''; state.cmdIndex = 0;
  if(id.indexOf('acc:')===0){
    var opened = openChat(id.slice(4));
    if(FLOAT_KIND==='command'){
      var finish = function(){
        invoke('window_control', {action:'focus_main'}).catch(function(){});
        closeStackFloat();
      };
      if(opened && opened.then) opened.then(finish, finish);
      else finish();
    } else { state.cmd = false; render(); }
    return;
  }
  if(FLOAT_KIND==='command') closeStackFloat();
  else { state.cmd = false; render(); }
}
function sendChatMessage(kind, text, extra1, extra2){
  if(adapterSendChatMessage(kind, text, extra1, extra2)) return;
  var a = acc(state.activeId);
  if(!CHATS[a.id]) CHATS[a.id] = [];
  CHATS[a.id].push(['me','',text,kind,extra1,extra2]);
  a.preview = kind==='text' ? '我: '+text : '我: ['+(kind==='file'?'文件':kind==='image'?'图片':'语音')+']';
  a.time = '刚刚';
  /* sending my own message does not move the session in the online list */
  state.drafts[a.id] = '';
  state.modal = null;
  state.generating[a.id] = true;
  render();
  if(genTimers[a.id]) clearTimeout(genTimers[a.id]);
  genTimers[a.id] = setTimeout(function(){
    delete genTimers[a.id];
    state.generating[a.id] = false;
    var reply = a.state==='offline' ? '（登录态失效，消息未送达）'
      : a.state==='limited' ? '（已限额，约 2 小时后重置）'
      : a.prov==='group' ? '收到。' + ((a.members||[]).length) + ' 位成员各自回复中。'
      : REPLIES[Math.floor(Math.random()*REPLIES.length)];
    CHATS[a.id].push(['ai', a.prov==='group'?'Muse':'', reply]);
    a.preview = reply;
    a.time = '刚刚';
    /* a reply only reorders when it lands as unread; reading it later
       clears the badge but keeps the slot */
    if(state.activeId!==a.id || state.view!=='chats'){ a.unread++; moveOnlineToFront(a); }
    render();
  }, 1600);
}
var voiceTimer = null, voiceSec = 0;
function startVoiceTimer(){
  stopVoiceTimer(); voiceSec = 0;
  voiceTimer = setInterval(function(){
    voiceSec++;
    var el = spaceById('voice-time');
    if(el) el.textContent = Math.floor(voiceSec/60)+':'+('0'+(voiceSec%60)).slice(-2);
    else stopVoiceTimer();
  }, 1000);
}
function stopVoiceTimer(){ if(voiceTimer){ clearInterval(voiceTimer); voiceTimer = null; } }

/* 下载进度走真 download-event，假 ticker 已删 */

/* ---------------- context menu (glass) ---------------- */
var ctxMenuEl = null;
function closeCtx(){ if(ctxMenuEl) ctxMenuEl.classList.remove('show'); }
function openCtx(x, y, items){
  if(!ctxMenuEl){
    ctxMenuEl = document.createElement('div');
    ctxMenuEl.className = 'dd-menu ctx-menu';
    ctxMenuEl.setAttribute('role','menu');
    (spaceById('stackspace-root')||document.body).appendChild(ctxMenuEl);
    ctxMenuEl.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  }
  var appEl = spaceById('stackspace-app');
  ctxMenuEl.classList.toggle('dark',
    !!appEl && appEl.getAttribute('data-theme')==='dark');
  ctxMenuEl.innerHTML = items.map(function(it, i){
    if(it.sep) return '<div class="ctx-sep"></div>';
    return '<button type="button" class="ctx-item'+(it.danger?' danger':'')+
      '" role="menuitem" data-ctx-i="'+i+'"'+(it.disabled?' disabled':'')+'>'+
      '<span class="ctx-ic">'+(it.icon||'')+'</span><span>'+esc(it.label)+'</span>'+
      (it.hint?'<span class="ctx-hint">'+esc(it.hint)+'</span>':'')+'</button>';
  }).join('');
  ctxMenuEl.querySelectorAll('[data-ctx-i]').forEach(function(el){
    el.addEventListener('click', function(){
      var it = items[+el.getAttribute('data-ctx-i')];
      closeCtx();
      if(it && it.fn) it.fn();
    });
  });
  ctxMenuEl.style.visibility = 'hidden';
  ctxMenuEl.classList.add('show');
  var w = ctxMenuEl.offsetWidth, h = ctxMenuEl.offsetHeight;
  var left = Math.max(8, Math.min(x, window.innerWidth-w-8));
  var top = Math.max(8, Math.min(y, window.innerHeight-h-8));
  ctxMenuEl.style.left = left+'px';
  ctxMenuEl.style.top = top+'px';
  ctxMenuEl.style.transformOrigin =
    (x>left+w/2?'right':'left')+' '+(y>top+h/2?'bottom':'top');
  ctxMenuEl.style.visibility = '';
}
document.addEventListener('pointerdown', function(e){
  if(ctxMenuEl && ctxMenuEl.classList.contains('show') &&
     !ctxMenuEl.contains(e.target)) closeCtx();
}, true);
window.addEventListener('resize', closeCtx);
document.addEventListener('scroll', function(e){
  if(ctxMenuEl && ctxMenuEl.classList.contains('show') &&
     e.target!==ctxMenuEl) closeCtx();
}, true);
function renameAccount(id){
  openAccountModal(id,'basic');
  var inp = spaceById('acc-name');
  if(inp){ inp.focus(); inp.select(); }
}
/* ---------- rail platforms: show / hide / edit without settings ---------- */
function setRailPlatform(id, on){
  if(!SETTINGS.railPlatforms) SETTINGS.railPlatforms = {};
  SETTINGS.railPlatforms[id] = !!on;
  if(!on && state.filter===id) state.filter = 'all';
  saveRailVis();
}
function markJustAdded(id){
  state.justAdded = id;
  setTimeout(function(){ if(state.justAdded===id) state.justAdded = null; }, 700);
}
function showPlatform(id){
  setRailPlatform(id, true);
  markJustAdded(id);
  render();
  toast('已把「'+prov(id).label+'」添加到左栏');
}
function hidePlatform(id){
  var label = prov(id).label;
  setRailPlatform(id, false);
  render();
  toast('已隐藏「'+label+'」，点左栏「+」可加回', '撤销', function(){
    showPlatform(id);
  });
}
function openEditPlatform(id){
  var p = prov(id);
  state.modal = {type:'editPlatform', id:id, color:p.color, visible:railShown(id)};
  state.plus = false;
  render();
  var inp = spaceById('plat-edit-name');
  if(inp){ inp.focus(); inp.select(); }
}
function platformCtxItems(id){
  if(id==='all' || id==='online')
    return [{label:'常驻左栏', icon:ICON.pin, disabled:true, hint:'不可隐藏'}];
  var p = prov(id);
  return [
    {label:'编辑平台…', icon:ICON.edit, fn:function(){ openEditPlatform(id); }},
    {label:id==='group'?'新建群聊':'新增账号', icon:ICON.plus, fn:function(){
      state.modal = id==='group' ? {type:'newGroup', members:[]}
        : {type:'newAccount', prov:id, login:'web'};
      render();
    }},
    {sep:true},
    {label:'在左栏隐藏', icon:ICON.eyeOff, hint:'点「+」加回',
     fn:function(){ hidePlatform(id); }}
  ];
}
function accountCtxItems(id, online){
  var a = acc(id), isGroup = a.prov==='group', open = isOpen(id);
  var items = [{label:'打开会话', icon:ICON.chat, fn:function(){ openChat(id); }}];
  if(!online) items.push({
    label:a.pinned?'取消置顶':'置顶', icon:ICON.pin,
    fn:function(){
      a.pinned = !a.pinned; adapterPinToggle(a.id); render();
      toast(a.pinned ? '已置顶「'+a.name+'」' : '已取消置顶');
    }});
  items.push({label:isGroup?'重命名群聊':'重命名', icon:ICON.edit,
    fn:function(){ renameAccount(id); }});
  items.push({label:'关闭页面', icon:ICON.x, disabled:!open,
    hint:(state.statusTexts && state.statusTexts[id]) || (state.generating[id] ? '正在回复' : (state.working && state.working[id]) ? '正在工作' : (open ? '释放内存' : '未打开')),
    fn:function(){ closeSession(id); }});
  items.push({label:isGroup?'群聊设置':'账号设置', icon:ICON.gear,
    fn:function(){ openAccountModal(id,'basic'); }});
  items.push({sep:true});
  items.push({label:isGroup?'解散群聊':'移除账号', icon:ICON.trash, danger:true,
    fn:function(){ askRemoveAccount(id); }});
  return items;
}
function nodeCtxItems(id){
  var n = node(id); if(!n) return [];
  var on = nodeEnabled(n);
  var src = isSubNode(n) ? sub(n.source) : null;
  var items = [
    {label:'单独测速', icon:ICON.refresh, disabled:!on,
     hint:on ? (n.latency!=null ? n.latency+' ms' : '') : '已停用',
     fn:function(){ testNodes([id],'该节点测速完成'); }},
    {label:n.link?'复制节点链接':'复制地址', icon:ICON.copy, hint:n.host+':'+n.port,
     fn:function(){
       var addr = n.link || (n.host+':'+n.port);
       if(navigator.clipboard && navigator.clipboard.writeText)
         navigator.clipboard.writeText(addr).then(
           function(){ toast('已复制「'+n.name+'」的'+(n.link?'节点链接':'地址')); },
           function(){ toast(addr); });
       else toast(addr);
     }}
  ];
  if(src){
    items.splice(1, 0, {
      label:on?'停用节点':'启用节点', icon:on?ICON.pause:ICON.play,
      hint:'订阅「'+src.name+'」· 不可编辑',
      fn:function(){ toggleNodeEnabled(id); }
    });
  } else {
    items.splice(1, 0, {label:'编辑节点', icon:ICON.edit,
      fn:function(){ state.modal = {type:'node', id:id}; render(); }});
    items.push({sep:true});
    items.push({label:'删除节点', icon:ICON.trash, danger:true, fn:function(){
      confirmModal('删除节点',
        '删除「'+n.name+'」后，绑定它的账号会改走直连。',
        '删除',true,function(){
          var idx = NODES.indexOf(n);
          removeNodes([id]);
          state.modal = null; render();
          toast('已删除节点「'+n.name+'」','撤销',function(){
            NODES.splice(Math.min(idx,NODES.length),0,n); render();
          });
        });
    }});
  }
  return items;
}
function toggleNodeEnabled(id){
  var n = node(id); if(!n) return;
  n.enabled = !nodeEnabled(n);
  if(!n.enabled){
    var bound = boundCount(id);
    if(bound) ACCOUNTS.forEach(function(a){ if(a.proxy===id) a.proxy = 'direct'; });
    render();
    toast('已停用「'+n.name+'」'+(bound?'，'+bound+' 个绑定账号已改走直连':''));
  } else {
    render();
    testNodes([id], '已启用「'+n.name+'」并测速');
  }
}


/* ---------------- import subscription / node links ---------------- */
function captureImportInputs(m){
  var el;
  if((el = spaceById('imp-name'))) m.name = el.value;
  if((el = spaceById('imp-sub-text'))) m.subText = el.value;
  if((el = spaceById('imp-links-text'))) m.linksText = el.value;
}
function runImportParse(m, skipCapture){
  if(!skipCapture) captureImportInputs(m);
  if((m.tab||'sub')==='sub'){ adapterFetchSub(m); return; }
  var res = (m.tab||'sub')==='links'
    ? (function(){ var r = parseNodeLinks(m.linksText||'');
        return {kind:'links', nodes:r.nodes, bad:r.bad}; })()
    : parseSubscriptionInput(m.subText||'');
  m.parseError = '';
  if(!res.nodes.length){
    m.preview = null; m.previewKind = ''; m.previewBad = 0;
    m.parseError = res.kind==='empty'
      ? ((m.tab||'sub')==='links' ? '先粘贴至少一条节点链接。' : '先粘贴订阅链接或订阅内容。')
      : '没有解析到可用节点，检查一下链接是否完整（支持 Clash / Base64 订阅与 vless / ss / trojan 等节点链接）。';
    return;
  }
  /* re-importing a known subscription URL becomes an update of that sub */
  if(res.kind==='url' && !m.existingSubId){
    var known = SUBS.filter(function(x){ return x.url===res.url; })[0];
    if(known){
      m.existingSubId = known.id;
      if(!m.name) m.name = known.name;
    }
  }
  if(m.existingSubId && res.kind==='url'){
    var sb = sub(m.existingSubId);
    if(sb){
      var fresh = demoSubNodes(res.url, (sb.variant||0)+1);
      var keep = subNodes(sb.id).slice(0,2).map(function(n){
        return {name:n.name, proto:n.proto, host:n.host, port:n.port,
          user:n.user||'', pass:n.pass||'', link:n.link||''};
      });
      var keepKeys = {};
      keep.forEach(function(x){ keepKeys[nodeKey(x)] = 1; });
      res.nodes = keep.concat(fresh.filter(function(x){
        return !keepKeys[nodeKey(x)];
      }).slice(0,6));
    }
  }
  m.previewKind = res.kind;
  m.previewBad = res.bad||0;
  m.previewUrl = res.url||'';
  var seen = {};
  m.preview = [];
  res.nodes.forEach(function(pn){
    var key = nodeKey(pn);
    if(seen[key]) return;
    seen[key] = 1;
    var exist = NODES.filter(function(n){ return nodeKey(n)===key; })[0];
    var inSub = !!(exist && m.existingSubId && exist.source===m.existingSubId);
    m.preview.push({name:pn.name, proto:pn.proto, host:pn.host, port:pn.port,
      user:pn.user||'', pass:pn.pass||'', link:pn.link||'',
      dup:!!exist && !inSub, inSub:inSub,
      sel:inSub ? nodeEnabled(exist) : !exist});
  });
  resolvePreviewLocalExits(m);
}
function applyImport(m){
  if(adapterApplyImport(m)) return;
  var sel = m.preview.filter(function(x){ return x.sel; });
  var newIds = [];
  if(m.existingSubId){
    var sb = sub(m.existingSubId);
    if(!sb){ state.modal = null; render(); return; }
    sb.name = (m.name||'').trim() || sb.name;
    sb.updated = '刚刚';
    sb.variant = (sb.variant||0)+1;
    var keepKeys = {}, added = 0, removed = 0;
    m.preview.forEach(function(x){
      var key = nodeKey(x); keepKeys[key] = 1;
      var exist = subNodes(sb.id).filter(function(n){ return nodeKey(n)===key; })[0];
      if(exist){
        exist.name = x.name; exist.proto = x.proto; exist.link = x.link;
        exist.enabled = x.sel;
      } else {
        var nn = makeNode(x, sb.id);
        nn.enabled = x.sel;
        NODES.push(nn); added++;
        if(x.sel) newIds.push(nn.id);
      }
    });
    var gone = subNodes(sb.id).filter(function(n){ return !keepKeys[nodeKey(n)]; });
    removed = gone.length;
    if(gone.length) removeNodes(gone.map(function(n){ return n.id; }));
    /* a disabled node can't stay bound */
    var offIds = subNodes(sb.id).filter(function(n){ return !nodeEnabled(n); })
      .map(function(n){ return n.id; });
    if(offIds.length)
      ACCOUNTS.forEach(function(a){ if(offIds.indexOf(a.proxy)>=0) a.proxy = 'direct'; });
    state.modal = null; state.view = 'pools'; render();
    var msg = '订阅「'+sb.name+'」已更新：启用 '+sel.length+'/'+m.preview.length+' 个节点'+
      (added?'，新增 '+added+' 个':'')+(removed?'，移除 '+removed+' 个':'');
    if(newIds.length) testNodes(newIds, msg); else toast(msg);
    return;
  }
  if((m.tab||'sub')==='links'){
    sel.forEach(function(x){
      var nn = makeNode(x, 'manual');
      NODES.push(nn); newIds.push(nn.id);
    });
    state.modal = null; state.view = 'pools'; render();
    testNodes(newIds, '已导入 '+sel.length+' 个节点');
    return;
  }
  var url = m.previewUrl || (m.subText||'').trim();
  var name = (m.name||'').trim();
  if(!name){
    try{ name = new URL(url).hostname; }catch(e){ name = '导入的订阅'; }
  }
  var nsb = {id:uid('s'), name:name, url:url, updated:'刚刚', variant:0, autoSelect:false};
  SUBS.push(nsb);
  sel.forEach(function(x){
    var nn = makeNode(x, nsb.id);
    NODES.push(nn); newIds.push(nn.id);
  });
  state.modal = null; state.view = 'pools'; render();
  testNodes(newIds, '订阅「'+name+'」导入完成，启用 '+sel.length+' 个节点');
}

/* ---------------- binding ---------------- */
function bind(){
  var app = spaceById('stackspace-app');
  function markBound(el, key){
    el.__bound = el.__bound || {};
    if(el.__bound[key]) return true;
    el.__bound[key] = 1; return false;
  }
  function on(sel, ev, fn){
    app.querySelectorAll(sel).forEach(function(el){
      if(markBound(el, sel+'|'+ev)) return;
      el.addEventListener(ev, function(e){ fn(el, e); });
    });
  }
  function byId(id){ return spaceById(id); }
  function click(id, fn){
    var el = byId(id);
    if(el && !markBound(el, 'click#'+id)) el.addEventListener('click', fn);
  }
  function bindEmptyActs(scope){
    scope.querySelectorAll('[data-empty-act]').forEach(function(el){
      if(markBound(el,'empty-act')) return;
      el.addEventListener('click', function(){
        var act = el.getAttribute('data-empty-act');
        if(act==='all'){
          state.filter = 'all'; state.view = 'chats';
          state.query = ''; state.stageOpen = false; render();
        }
        else if(act==='clear-search'){
          state.query = ''; render();
          var s = byId('search'); if(s) s.focus();
        }
        else if(act==='new-account'){
          state.modal = {type:'newAccount',
            prov:el.getAttribute('data-prov')||'Muse', login:'web'};
          render();
        }
        else if(act==='add-node'){ state.modal = {type:'node'}; render(); }
        else if(act==='local-port'){ openLocalNodeModal(); }
        else if(act==='import-sub'){ state.modal = {type:'importSub', tab:'sub'}; render(); }
        else if(act==='todo-focus'){
          var i = byId('todo-input'); if(i) i.focus();
        }
        else if(act==='trash-back-todo'){ state.todoShowTrash = false; render(); }
        else if(act==='trash-back-note'){ state.noteShowTrash = false; render(); }
        else if(act==='dl-folder'){ toast('已打开下载目录 ~/Downloads/Stack'); }
      });
    });
  }
  bindEmptyActs(app);

  /* topbar */
  click('logo-btn', function(){ state.view='chats'; state.panel=null; state.drawer=false; render(); });
  on('[data-view]','click',function(el){
    var v = el.getAttribute('data-view');
    if(state.view===v && v!=='chats') v = 'chats';
    state.view = v; state.panel = null; state.drawer = false; state.plus = false; render();
  });
  click('cmd-btn', function(){ state.cmd = !state.cmd; state.cmdQuery=''; state.cmdIndex=0; render(); });
  click('dl-btn', function(e){
    e.stopPropagation();
    if(state.panel==='dl') markDlAutoClosed();
    state.panel = state.panel==='dl' ? null : 'dl';
    if(state.panel) state.drawer = false;
    state.plus = false; render();
  });
  click('logs-btn', function(e){
    e.stopPropagation();
    state.panel = state.panel==='logs' ? null : 'logs';
    if(state.panel){ state.drawer = false; loadLogs(); }
    state.plus = false; render();
  });
  click('log-refresh', function(){ loadLogs(); });
  on('[data-log-filter]','click',function(el){
    logFilter = el.getAttribute('data-log-filter'); logScrollBottom = true; render();
  });
  click('log-copy', function(){
    var text = LOG_LINES.filter(function(l){
      return logFilter!=='tracker' || l.indexOf('tracker')>=0;
    }).join('\n');
    if(navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(
        function(){ toast('已复制日志（'+text.split('\n').length+' 行）'); },
        function(){ toast('复制失败'); });
    else toast('复制失败');
  });
  click('log-reveal', function(){
    if(IS_TAURI) invoke('reveal_diagnostic_log').catch(function(e){ toast('打开失败：'+e); });
    else toast(LOG_PATH || 'diagnostics.log');
  });
  on('[data-theme-set]','click',function(el){
    var v = el.getAttribute('data-theme-set');
    state.themeMode = v;
    state.theme = v==='auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : v;
    render();
  });
  click('win-min', function(){ toast('已最小化到托盘，在线会话保持运行'); });
  click('win-max', function(){
    spaceById('stackspace-root').classList.toggle('maxed');
    toast(spaceById('stackspace-root').classList.contains('maxed')?'已最大化':'已还原窗口');
    setTimeout(function(){ positionSegThumbs(); repositionPills(); }, 60);
  });
  click('win-close', function(){
    confirmModal('退出 Stack','退出后在线会话会关闭，账号登录态保留在本机，下次打开直接恢复。','退出',true,function(){
      state.modal = null; state.exited = true; render();
    });
  });
  click('settings-btn', function(){
    state.settings = true; state.setQuery=''; state.setPaneAnim = true;
    render(); resetSetPane();
  });

  /* platform rail + list */
  on('[data-filter]','click',function(el){
    state.filter = el.getAttribute('data-filter');
    state.view = 'chats'; state.panel = null; state.drawer = false; state.plus = false;
    state.stageOpen = false;
    render();
  });
  /* right-click a platform icon: edit / hide, no settings trip */
  on('[data-filter]','contextmenu',function(el,e){
    e.preventDefault(); e.stopPropagation();
    openCtx(e.clientX, e.clientY,
      platformCtxItems(el.getAttribute('data-filter')));
  });
  click('rail-add-btn', function(e){
    e.stopPropagation();
    state.plus = false;
    state.modal = {type:'addPlatform', color:PLAT_COLORS[0]};
    render();
  });
  on('[data-plat-show]','click',function(el){
    showPlatform(el.getAttribute('data-plat-show'));
  });
  function keepPlatInputs(){
    var m = state.modal; if(!m) return;
    var pairs = [['plat-new-name','name'],['plat-new-url','url'],
      ['plat-new-letter','letter'],['plat-edit-name','name'],
      ['plat-edit-url','url'],['plat-edit-letter','letter']];
    pairs.forEach(function(pr){
      var el = byId(pr[0]); if(el) m[pr[1]] = el.value;
    });
  }
  on('[data-plat-color]','click',function(el){
    keepPlatInputs();
    if(state.modal) state.modal.color = el.getAttribute('data-plat-color');
    render();
  });
  click('plat-custom-create', function(){
    var name = ((byId('plat-new-name')||{}).value||'').trim();
    if(!name){
      toast('先填平台名称');
      var n = byId('plat-new-name'); if(n) n.focus();
      return;
    }
    var letter = ((byId('plat-new-letter')||{}).value||'').trim() || name.slice(0,1);
    var url = ((byId('plat-new-url')||{}).value||'').trim();
    adapterCreatePlatform(name, url, letter.slice(0,2),
      (state.modal&&state.modal.color)||PLAT_COLORS[0]);
  });
  click('plat-visible-toggle', function(){
    if(!state.modal) return;
    state.modal.visible = !state.modal.visible;
    this.classList.toggle('on', !!state.modal.visible);
    this.setAttribute('aria-checked', !!state.modal.visible);
  });
  click('plat-edit-save', function(){
    var m = state.modal; if(!m) return;
    var name = ((byId('plat-edit-name')||{}).value||'').trim();
    if(!name){
      toast('显示名称不能为空');
      var n = byId('plat-edit-name'); if(n) n.focus();
      return;
    }
    adapterSavePlatformEdit(m, name);
  });
  function bindRows(scope){
    scope.querySelectorAll('[data-row]').forEach(function(el){
      el.addEventListener('click', function(e){
        if(Date.now() < suppressRowClickUntil) return;
        if(e.target.closest('[data-pin]') || e.target.closest('[data-close-session]')) return;
        openChat(el.getAttribute('data-row'));
      });
      el.addEventListener('keydown', function(e){
        if(e.key==='Enter') openChat(el.getAttribute('data-row'));
      });
      /* browser-tab style: middle-click an online row closes that session.
         mousedown only suppresses autoscroll/selection; the close itself
         waits for auxclick (a completed middle click), so pressing and
         dragging off the row cancels, and the reflow after closing can't
         turn the same click into a second close on the row that slides up.
         Right-click (button 2) is left alone. */
      el.addEventListener('mousedown', function(e){
        if(e.button===1 && state.filter==='online') e.preventDefault();
      });
      el.addEventListener('auxclick', function(e){
        if(e.button!==1 || state.filter!=='online') return;
        e.preventDefault();
        e.stopPropagation();
        closeSession(el.getAttribute('data-row'));
      });
      el.addEventListener('contextmenu', function(e){
        e.preventDefault(); e.stopPropagation();
        openCtx(e.clientX, e.clientY,
          accountCtxItems(el.getAttribute('data-row'),
            state.filter==='online'));
      });
      /* 拖拽排序（指针拖动，6px 阈值防误触点击；在线/搜索时不拖） */
      el.addEventListener('mousedown', function(e){
        if(e.button!==0 || state.filter==='online' || state.query.trim()) return;
        if(e.target.closest('button,input,textarea,select,a')) return;
        var listEl = el.parentElement;
        if(!listEl || listEl.id!=='list-scroll') return;
        var rowEls = Array.prototype.slice.call(listEl.querySelectorAll('[data-row]'));
        var from = rowEls.indexOf(el); if(from<0) return;
        var visible = visibleAccounts();
        var pinnedGroup = !!(visible[from] && visible[from].pinned);
        var lo = from, hi = from;
        while(lo>0 && !!(visible[lo-1] && visible[lo-1].pinned)===pinnedGroup) lo--;
        while(hi<rowEls.length-1 && !!(visible[hi+1] && visible[hi+1].pinned)===pinnedGroup) hi++;
        var tops = rowEls.map(function(r){ return r.offsetTop; });
        var slot = (from<rowEls.length-1 ? tops[from+1]-tops[from]
          : el.offsetHeight+2);
        var startY = e.clientY, startScroll = listEl.scrollTop;
        var dragging = false, target = from, cancelled = false;
        function onMove(ev){
          var dy = ev.clientY - startY + (listEl.scrollTop - startScroll);
          if(!dragging){
            if(Math.abs(ev.clientY-startY) < 6) return;
            dragging = true;
            el.classList.add('row-dragging');
            listEl.classList.add('list-dragging');
            document.body.style.cursor = 'grabbing';
          }
          ev.preventDefault();
          /* 边缘自动滚动 */
          var lr = listEl.getBoundingClientRect();
          if(ev.clientY < lr.top+36) listEl.scrollTop -= 10;
          else if(ev.clientY > lr.bottom-36) listEl.scrollTop += 10;
          dy = ev.clientY - startY + (listEl.scrollTop - startScroll);
          el.style.transform = 'translateY('+dy+'px)';
          var center = tops[from] + slot/2 + dy;
          target = from;
          for(var i=lo;i<=hi;i++){
            if(i===from) continue;
            var c = tops[i] + slot/2;
            if(i<from && center < c) { target = Math.min(target, i); }
            if(i>from && center > c) { target = Math.max(target, i); }
          }
          rowEls.forEach(function(r,i){
            if(i===from) return;
            var shift = 0;
            if(from<target && i>from && i<=target) shift = -slot;
            else if(from>target && i<from && i>=target) shift = slot;
            r.style.transform = shift ? 'translateY('+shift+'px)' : '';
          });
        }
        function cleanup(){
          document.removeEventListener('mousemove', onMove, true);
          document.removeEventListener('mouseup', onUp, true);
          document.removeEventListener('keydown', onKey, true);
          rowEls.forEach(function(r){ r.style.transform=''; });
          el.classList.remove('row-dragging');
          listEl.classList.remove('list-dragging');
          document.body.style.cursor = '';
        }
        function onKey(ev){ if(ev.key==='Escape' && dragging){ cancelled=true; cleanup(); } }
        function onUp(){
          var wasDragging = dragging;
          cleanup();
          if(!wasDragging || cancelled) return;
          suppressRowClickUntil = Date.now() + 300;
          if(target===from) return;
          var visIds = visible.map(function(a){ return a.id; });
          var moved = visIds.splice(from,1)[0];
          visIds.splice(target,0,moved);
          /* 合并回全量顺序：可见槽位按新序填，其余账号相对位置不动 */
          var global = sessionOrder().filter(function(id){
            return ACCOUNTS.some(function(a){ return a.id===id; }); });
          ACCOUNTS.forEach(function(a){ if(global.indexOf(a.id)<0) global.push(a.id); });
          var vi = 0;
          global = global.map(function(id){
            return visIds.indexOf(id)>=0 ? visIds[vi++] : id; });
          saveSessionOrder(global);
          render();
        }
        document.addEventListener('mousemove', onMove, true);
        document.addEventListener('mouseup', onUp, true);
        document.addEventListener('keydown', onKey, true);
      });
    });
    scope.querySelectorAll('[data-close-session]').forEach(function(el){
      el.addEventListener('click', function(e){
        e.stopPropagation();
        closeSession(el.getAttribute('data-close-session'));
      });
    });
    scope.querySelectorAll('[data-pin]').forEach(function(el){
      el.addEventListener('click', function(e){
        e.stopPropagation();
        var a = acc(el.getAttribute('data-pin'));
        a.pinned = !a.pinned; adapterPinToggle(a.id); render();
        toast(a.pinned ? '已置顶「'+a.name+'」' : '已取消置顶');
      });
    });
  }
  bindRows(app);
  var search = byId('search');
  if(search) search.addEventListener('input', function(){
    state.query = search.value;
    var rows = visibleAccounts();
    var ls = byId('list-scroll');
    ls.innerHTML = rows.length ? rows.map(rowHtml).join('')
      : emptyHtml(ICON.search,'未找到「'+esc(state.query)+'」',
          '没有匹配的账号，换个关键词试试',
          emptyBtn('clear-search','清除搜索',true));
    bindRows(ls); bindEmptyActs(ls);
    var clr = byId('search-clear');
    if(state.query && !clr){ render(); var s2=byId('search'); s2.focus(); s2.setSelectionRange(s2.value.length,s2.value.length); }
  });
  click('search-clear', function(){ state.query=''; render(); byId('search').focus(); });
  click('plus-btn', function(e){
    e.stopPropagation(); state.plus = !state.plus; state.panel = null; render();
  });
  on('[data-plus]','click',function(el){
    state.plus = false;
    var v = el.getAttribute('data-plus');
    if(v==='group') state.modal = {type:'newGroup', members:[]};
    else if(v==='node'){ state.view='pools'; state.modal = {type:'node'}; }
    else if(v==='import'){ state.view='pools'; state.modal = {type:'importSub', tab:'sub'}; }
    else state.modal = {type:'newAccount', prov:v, login:'web'};
    render();
  });

  /* stage */
  click('back-btn', function(){ state.stageOpen = false; render(); });
  click('todo-btn', function(e){
    e.stopPropagation();
    state.panel = state.panel==='todo' ? null : 'todo';
    state.panelTab = 'todo';
    if(state.panel) state.drawer = false;
    state.plus = false;
    render();
    if(state.panel==='todo'){
      var inp = byId('todo-input'); if(inp) inp.focus();
    }
  });
  click('note-btn', function(e){
    e.stopPropagation();
    state.panel = state.panel==='notes' ? null : 'notes';
    state.panelTab = 'notes';
    if(state.panel) state.drawer = false;
    state.plus = false;
    render();
  });
  /* 悬浮窗顶栏：拖动/双击最大化/三按钮（预览由模拟窗框接管同名属性） */
  var ftb = app.querySelector('.float-titlebar');
  if(ftb && !ftb.__floatBound){
    ftb.__floatBound = true;
    ftb.addEventListener('mousedown', function(e){
      if(e.button!==0 || e.target.closest('button')) return;
      invoke('window_control', {action:'start_dragging'})
        .catch(function(){});
    });
    ftb.querySelectorAll('[data-float-win-action]').forEach(function(btn){
      btn.addEventListener('click', function(){
        invoke('window_control', {action:btn.getAttribute('data-float-win-action')})
          .catch(function(){});
      });
      btn.addEventListener('mousedown', function(e){ e.stopPropagation(); });
    });
  }
  click('refresh-btn', function(){
    var a = acc(state.activeId), b = this;
    b.classList.remove('spinning'); void b.offsetWidth; b.classList.add('spinning');
    setTimeout(function(){
      if(a.state==='offline'){
        toast('登录态已失效，在详情里重新登录');
      } else toast('已原地刷新到最新');
    }, 650);
  });
  click('drawer-btn', function(){
    state.drawer = !state.drawer;
    if(state.drawer){ state.panel = null; state.plus = false; }
    else state.addMember = false;
    render();
  });
  /* left-column panels have no back/close head: re-clicking the same
     button toggles them off, a rail icon returns to the session list */
  on('[data-edit-acc]','click',function(el){
    openAccountModal(state.activeId, el.getAttribute('data-edit-acc'));
  });
  on('[data-op]','click',function(el){
    var v = el.getAttribute('data-op'), a = acc(state.activeId);
    if(v==='settings') openAccountModal(a.id,'basic');
    else if(v==='avatar'){ state.modal = {type:'avatar', id:a.id, color:a.color, letter:a.letter}; render(); }
    else if(v==='tz'){ state.modal = {type:'tz', id:a.id}; render(); }
    else if(v==='quota'){ state.modal = {type:'quota', id:a.id}; render(); }
    else if(v==='test-ext'){ toast('「'+a.name+'」连接正常'); }
    else if(v==='relogin'){ state.modal = {type:'relogin', id:a.id, tab:'web'}; render(); }
  });
  /* group drawer */
  click('member-add-btn', function(){ state.addMember = !state.addMember; render(); });
  on('[data-member-add]','click',function(el){
    var a = acc(state.activeId), id = el.getAttribute('data-member-add');
    a.members = a.members||[]; a.members.push(id);
    a.tag = '群('+(a.members.length)+')';
    render(); toast('已把「'+acc(id).name+'」加入群聊');
  });
  on('[data-member-remove]','click',function(el){
    var a = acc(state.activeId), id = el.getAttribute('data-member-remove');
    a.members = (a.members||[]).filter(function(m){return m!==id;});
    a.tag = '群('+(a.members.length)+')';
    render();
    toast('已把「'+acc(id).name+'」移出群聊','撤销',function(){
      a.members.push(id); a.tag='群('+(a.members.length)+')'; render();
    });
  });
  on('[data-group-lib]','click',function(el){
    state.modal = {type:'groupLib', id:state.activeId, lib:el.getAttribute('data-group-lib')};
    render();
  });

  /* composer */
  var composer = byId('composer'), sendBtn = byId('send-btn');
  if(composer){
    function syncSend(){
      sendBtn.disabled = !composer.value.trim();
      composer.style.height = 'auto';
      composer.style.height = Math.min(composer.scrollHeight, 110)+'px';
    }
    syncSend();
    composer.addEventListener('input', function(){
      state.drafts[state.activeId] = composer.value; syncSend();
    });
    composer.addEventListener('keydown', function(e){
      if(e.key==='Enter' && !e.shiftKey){
        e.preventDefault();
        if(composer.value.trim()) sendChatMessage('text', composer.value.trim());
      }
    });
    sendBtn.addEventListener('click', function(){
      if(composer.value.trim()) sendChatMessage('text', composer.value.trim());
    });
  }
  on('[data-comp]','click',function(el){
    var v = el.getAttribute('data-comp');
    state.modal = {type:v};
    render();
    if(v==='voice') startVoiceTimer();
  });

  /* contacts page */
  on('[data-contact-open]','click',function(el,e){
    if(e.target.closest('button')) return;
    openChat(el.getAttribute('data-contact-open'));
  });
  on('[data-contact-remove]','click',function(el){ askRemoveAccount(el.getAttribute('data-contact-remove')); });
  on('[data-contact-open]','contextmenu',function(el,e){
    e.preventDefault(); e.stopPropagation();
    openCtx(e.clientX, e.clientY,
      accountCtxItems(el.getAttribute('data-contact-open'), false));
  });
  on('[data-node-row]','contextmenu',function(el,e){
    e.preventDefault(); e.stopPropagation();
    openCtx(e.clientX, e.clientY,
      nodeCtxItems(el.getAttribute('data-node-row')));
  });

  /* pools page */
  click('pool-test-all', function(){ testNodes(null); });
  click('pool-import', function(){
    state.modal = {type:'importSub', tab:'sub'}; render();
  });
  click('pool-add-node', function(){ state.modal = {type:'node'}; render(); });
  click('pool-local-port', function(){ openLocalNodeModal('SOCKS5'); });
  on('[data-local-preset]','click',function(el){
    var m = state.modal; if(!m) return;
    var proto = el.getAttribute('data-local-preset');
    m.proto = proto;
    if(!((byId('node-name')||{}).value||'').trim()) m.nameVal = '本地端口 7890';
    else m.nameVal = byId('node-name').value;
    m.hostVal = '127.0.0.1';
    m.portVal = ((byId('node-port')||{}).value||'').trim() || '7890';
    var curLink = ((byId('node-link')||{}).value || '').trim();
    /* 链接为空或本就是本地预设链接时随协议同步；用户手填的真链接保留 */
    m.linkVal = (!curLink || /^(socks5|http):\/\/127\.0\.0\.1:\d+$/.test(curLink))
      ? proto.toLowerCase()+'://127.0.0.1:'+m.portVal : curLink;
    m.userVal = (byId('node-user')||{}).value || '';
    m.passVal = (byId('node-pass')||{}).value || '';
    resolveLocalIntoStatus(m, proto, '127.0.0.1', parseInt(m.portVal,10)||7890,
      localProxyLink(proto, '127.0.0.1', m.portVal, m.userVal, m.passVal),
      '已填本地端口：'+proto+' · 127.0.0.1:'+m.portVal,
      '，改成你本机代理实际端口后保存。');
    render();
  });
  click('acc-skip-sys', function(){
    var m = state.modal; if(!m) return;
    var a = acc(m.id);
    m.skipSys = !(m.skipSys!=null ? m.skipSys : !!(a && a.proxySkipSystemProxy));
    this.classList.toggle('on', !!m.skipSys);
  });
  on('[data-node-toggle]','click',function(el){
    toggleNodeEnabled(el.getAttribute('data-node-toggle'));
  });
  on('[data-sub-update]','click',function(el){
    var sb = sub(el.getAttribute('data-sub-update')); if(!sb) return;
    state.modal = {type:'importSub', tab:'sub',
      name:sb.name, subText:sb.url, existingSubId:sb.id};
    runImportParse(state.modal);
    render();
  });
  on('[data-sub-del]','click',function(el){
    var sb = sub(el.getAttribute('data-sub-del')); if(!sb) return;
    var list = subNodes(sb.id);
    confirmModal('删除订阅',
      '删除订阅「'+sb.name+'」会同时移除它的 '+list.length+' 个节点，绑定这些节点的账号会改走直连。',
      '删除', true, function(){
        var sIdx = SUBS.indexOf(sb);
        var removed = list.map(function(n){
          return {n:n, idx:NODES.indexOf(n)};
        });
        SUBS.splice(sIdx,1);
        ACCOUNTS.forEach(function(a){
          if(a.proxy==='auto:'+sb.id) a.proxy = 'direct';
        });
        removeNodes(list.map(function(n){ return n.id; }));
        state.modal = null; render();
        toast('已删除订阅「'+sb.name+'」','撤销',function(){
          SUBS.splice(Math.min(sIdx,SUBS.length),0,sb);
          removed.sort(function(a,b){ return a.idx-b.idx; }).forEach(function(r){
            NODES.splice(Math.min(r.idx,NODES.length),0,r.n);
          });
          render();
        });
      });
  });
  on('[data-pool-auto]','click',function(el){
    var pid = el.getAttribute('data-pool-auto');
    var on = !poolAutoSelect(pid);
    setPoolAutoSelect(pid, on);
    /* re-render so 已开启/已关闭 and 当前最优/当前最快 follow the switch */
    render();
    toast(on ? '本池自动测速选优已开启' : '本池自动测速选优已关闭');
  });
  on('[data-node-test]','click',function(el){
    testNodes([el.getAttribute('data-node-test')],'该节点测速完成');
  });
  on('[data-node-edit]','click',function(el){
    state.modal = {type:'node', id:el.getAttribute('data-node-edit')}; render();
  });
  on('[data-node-del]','click',function(el){
    var id = el.getAttribute('data-node-del'), n = node(id);
    confirmModal('删除节点',
      '删除「'+n.name+'」后，绑定它的账号会改走直连。',
      '删除',true,function(){
        var idx = NODES.indexOf(n);
        removeNodes([id]);
        state.modal = null; render();
        toast('已删除节点「'+n.name+'」','撤销',function(){
          NODES.splice(Math.min(idx,NODES.length),0,n); render();
        });
      });
  });

  /* todo / notes panels (separate buttons, no in-panel tabs;
     legacy float window keeps its tab switcher) */
  on('[data-panel-tab]','click',function(el){
    var tab = el.getAttribute('data-panel-tab');
    if(tab===state.panelTab) return;
    state.panelTab = tab;
    if(FLOAT_MODE) state.panel = tab==='notes' ? 'notes' : 'todo';
    render();
  });
  function gotoHubSettings(){
    if(FLOAT_MODE){ toast('资源中心在主窗「设置 · 网络与诊断」里配置'); return; }
    state.panel = null; state.drawer = false; state.settings = true; state.setCat = 'network';
    state.setQuery = ''; state.setPaneAnim = true; render(); resetSetPane();
  }
  click('sync-pill', function(){
    if(!hubConfigured()){ gotoHubSettings(); return; }
    if(state.syncState==='syncing') return;
    syncCycle();
    setTimeout(function(){ if(hubConfigured()) toast('已同步到资源中心'); }, 800);
  });
  click('sync-goto-set', gotoHubSettings);
  on('[data-todo-send]','click',function(el){
    var t = findTodo(el.getAttribute('data-todo-send')); if(!t) return;
    state.panel = null;
    sendChatMessage('text', t.text);
    toast('已发给「'+acc(state.activeId).name+'」');
  });
  click('note-send', function(){
    var n = findNote(state.noteId); if(!n) return;
    state.panel = null;
    sendChatMessage('text', (n.title?n.title+'\n':'')+n.body);
    toast('已发给「'+acc(state.activeId).name+'」');
  });
  click('data-undo', undoData);
  click('data-redo', redoData);
  click('todo-trash-toggle', function(){
    state.todoShowTrash = !state.todoShowTrash; state.purgeArm = null; render();
  });
  click('note-trash-toggle', function(){
    state.noteShowTrash = !state.noteShowTrash; state.purgeArm = null; render();
  });
  function autogrow(el, max){
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, max)+'px';
  }
  function addTodos(texts){
    pushHistory(texts.join('\n'));
    var added = texts.map(function(text){ return {id:uid('td'), text:text, done:false}; });
    added.forEach(function(t){ flashIds[t.id] = 1; });
    TODOS = added.concat(TODOS);
    state.todoDraft = '';
    syncCycle(); render();
    setTimeout(function(){ flashIds = {}; }, 1250);
    var inp = byId('todo-input'); if(inp) inp.focus();
  }
  var todoInput = byId('todo-input');
  if(todoInput){
    autogrow(todoInput, 96);
    todoInput.addEventListener('input', function(){
      state.todoDraft = todoInput.value; autogrow(todoInput, 96);
      var b = byId('todo-add-btn');
      if(b) b.classList.toggle('ready', !!todoInput.value.trim());
    });
    function submitTodo(){
      var text = todoInput.value.trim();
      if(!text){ todoInput.focus(); return; }
      addTodos([text]);
    }
    todoInput.addEventListener('keydown', function(e){
      if(e.key==='Enter' && !e.shiftKey && !e.isComposing){
        e.preventDefault(); submitTodo();
      }
    });
    todoInput.addEventListener('paste', function(e){
      var raw = (e.clipboardData||window.clipboardData).getData('text');
      if(!/\r|\n/.test(raw) || todoInput.value.trim()) return;
      var lines = splitPasteLines(raw);
      if(lines.length<2) return;
      e.preventDefault();
      addTodos(lines);
      toast('已拆成 '+lines.length+' 条待办');
    });
    click('todo-add-btn', submitTodo);
  }
  on('[data-todo-check]','click',function(el){
    var id = el.getAttribute('data-todo-check'), t = findTodo(id);
    if(!t) return;
    if(justDone[id]){ clearTimeout(justDone[id]); delete justDone[id]; render(); return; }
    if(!t.done){
      /* pop + strikethrough in place first, then sink into 已完成; re-click cancels */
      justDone[id] = setTimeout(function(){
        delete justDone[id];
        var cur = findTodo(id); if(!cur) return;
        pushHistory(); cur.done = true; syncCycle(); render();
      }, 520);
      render();
    } else {
      pushHistory(); t.done = false; syncCycle(); render();
    }
  });
  function openTodoEdit(id){
    if(justDone[id]){ clearTimeout(justDone[id]); delete justDone[id]; }
    state.todoEditId = id; render();
    var inp = byId('todo-edit');
    if(inp){ autogrow(inp, 110); inp.focus(); inp.select(); }
  }
  on('[data-todo-text]','dblclick',function(el){
    openTodoEdit(el.getAttribute('data-todo-text'));
  });
  on('[data-todo-edit]','click',function(el){
    openTodoEdit(el.getAttribute('data-todo-edit'));
  });
  var todoEdit = byId('todo-edit');
  if(todoEdit){
    var editId = state.todoEditId;
    autogrow(todoEdit, 110);
    todoEdit.addEventListener('input', function(){ autogrow(todoEdit, 110); });
    function saveTodoEdit(){
      if(state.todoEditId!==editId) return;
      var v = todoEdit.value.trim(), t = findTodo(editId);
      state.todoEditId = null;
      if(t && v && v!==t.text){ pushHistory(); t.text = v; syncCycle(); }
      render();
    }
    todoEdit.addEventListener('keydown', function(e){
      if(e.key==='Enter' && !e.shiftKey && !e.isComposing){
        e.preventDefault(); saveTodoEdit();
      } else if(e.key==='Escape'){
        e.stopPropagation(); state.todoEditId = null; render();
      }
    });
    todoEdit.addEventListener('blur', function(){ setTimeout(saveTodoEdit, 150); });
  }
  on('[data-todo-del]','click',function(el){
    var id = el.getAttribute('data-todo-del');
    if(!findTodo(id) || pendingDel[id]) return;
    if(justDone[id]){ clearTimeout(justDone[id]); delete justDone[id]; }
    if(state.todoEditId===id) state.todoEditId = null;
    /* row turns into 撤销 + red countdown for 4s, then lands in 回收站 */
    var entry = {startedAt:Date.now(), timer:0, tick:0};
    entry.timer = setTimeout(function(){
      clearInterval(entry.tick); delete pendingDel[id];
      var idx = -1;
      TODOS.forEach(function(t,i){ if(t.id===id) idx = i; });
      if(idx<0) return;
      pushHistory();
      var removed = TODOS.splice(idx,1)[0];
      removed.deletedAt = '刚刚';
      TRASH_TODOS.unshift(removed);
      syncCycle(); render();
    }, 4000);
    entry.tick = setInterval(function(){
      var elapsed = Date.now()-entry.startedAt;
      var fill = spaceQuery('[data-pending-fill="'+id+'"]');
      if(fill) fill.style.transform =
        'scaleX('+Math.max(0, 1-elapsed/4000).toFixed(3)+')';
      if(elapsed>=3680){
        var row = spaceQuery('[data-todo-row="'+id+'"]');
        if(row){ row.style.opacity = '0'; row.style.transform = 'translateX(14px)'; }
      }
    }, 50);
    pendingDel[id] = entry;
    render();
  });
  on('[data-todo-undo-del]','click',function(el){
    var id = el.getAttribute('data-todo-undo-del'), p = pendingDel[id];
    if(p){ clearTimeout(p.timer); clearInterval(p.tick); delete pendingDel[id]; }
    render();
  });
  click('todo-done-toggle', function(){
    state.todoShowDone = !state.todoShowDone; render();
  });
  on('[data-todo-clear-done]','click',function(){
    var done = TODOS.filter(function(t){ return t.done; });
    if(!done.length) return;
    pushHistory();
    done.forEach(function(t){ t.deletedAt = '刚刚'; });
    TRASH_TODOS = done.concat(TRASH_TODOS);
    TODOS = TODOS.filter(function(t){ return !t.done; });
    syncCycle(); render();
    var ids = done.map(function(t){ return t.id; });
    toast('已清除 '+done.length+' 条已完成，进回收站','撤销',function(){
      var back = TRASH_TODOS.filter(function(t){ return ids.indexOf(t.id)>=0; });
      if(!back.length) return;
      pushHistory();
      TRASH_TODOS = TRASH_TODOS.filter(function(t){ return ids.indexOf(t.id)<0; });
      back.forEach(function(t){ delete t.deletedAt; });
      TODOS = TODOS.concat(back);
      syncCycle(); render();
    });
  });
  function armPurge(key){
    state.purgeArm = key; render();
    setTimeout(function(){
      if(state.purgeArm===key){ state.purgeArm = null; if(state.panel==='todo') render(); }
    }, 4000);
  }
  on('[data-trash-restore]','click',function(el){
    var parts = el.getAttribute('data-trash-restore').split(':');
    var kind = parts[0], id = parts[1], idx = -1;
    if(kind==='todo'){
      TRASH_TODOS.forEach(function(t,i){ if(t.id===id) idx = i; });
      if(idx<0) return;
      pushHistory();
      var t = TRASH_TODOS.splice(idx,1)[0];
      delete t.deletedAt; TODOS.unshift(t);
      toast('已恢复待办');
    } else {
      TRASH_NOTES.forEach(function(n,i){ if(n.id===id) idx = i; });
      if(idx<0) return;
      pushHistory();
      var n = TRASH_NOTES.splice(idx,1)[0];
      delete n.deletedAt; NOTES.unshift(n);
      toast('已恢复笔记「'+(n.title||'无标题')+'」');
    }
    syncCycle(); render();
  });
  on('[data-trash-purge]','click',function(el){
    var key = el.getAttribute('data-trash-purge');
    if(state.purgeArm!==key){ armPurge(key); return; }
    state.purgeArm = null;
    var parts = key.split(':');
    if(parts[0]==='todo')
      TRASH_TODOS = TRASH_TODOS.filter(function(t){ return t.id!==parts[1]; });
    else
      TRASH_NOTES = TRASH_NOTES.filter(function(n){ return n.id!==parts[1]; });
    undoStack = []; redoStack = []; /* permanent delete is not undoable */
    syncCycle(); render(); toast('已永久删除');
  });
  on('[data-trash-clear]','click',function(el){
    var kind = el.getAttribute('data-trash-clear'), key = kind+':all';
    if(state.purgeArm!==key){ armPurge(key); return; }
    state.purgeArm = null;
    if(kind==='todo') TRASH_TODOS = []; else TRASH_NOTES = [];
    undoStack = []; redoStack = [];
    syncCycle(); render(); toast('回收站已清空');
  });
  function newNote(){
    pushHistory();
    var n = {id:uid('nt'), title:'', body:'', pinned:false, time:'刚刚'};
    NOTES.unshift(n);
    state.noteId = n.id; state.noteShowTrash = false; state.notePreview = false;
    noteHistArmed = false;
    render();
    state.noteJustCreated = n.id;
    var t = byId('note-title'); if(t) t.focus();
    syncCycle();
  }
  click('note-new', newNote);
  click('note-new-empty', newNote);
  on('[data-note-open]','click',function(el){
    state.noteId = el.getAttribute('data-note-open');
    /* opening an existing note lands in preview; editing is one tap */
    state.notePreview = true; noteHistArmed = true; render();
  });
  click('note-back', function(){
    var n = findNote(state.noteId);
    if(n && !n.title.trim() && !n.body.trim()){
      NOTES = NOTES.filter(function(x){ return x.id!==n.id; });
      if(state.noteJustCreated===n.id && undoStack.length) undoStack.pop();
    }
    state.noteJustCreated = null;
    state.noteId = null; state.notePreview = false; render();
  });
  click('note-preview-toggle', function(){
    state.notePreview = !state.notePreview; render();
  });
  click('note-pin', function(){
    var n = findNote(state.noteId); if(!n) return;
    pushHistory(); n.pinned = !n.pinned; syncCycle(); render();
    toast(n.pinned ? '已置顶' : '已取消置顶');
  });
  click('note-del', function(){
    var idx = -1;
    NOTES.forEach(function(n,i){ if(n.id===state.noteId) idx = i; });
    if(idx<0) return;
    pushHistory();
    var removed = NOTES.splice(idx,1)[0];
    removed.deletedAt = '刚刚';
    TRASH_NOTES.unshift(removed);
    state.noteId = null; state.notePreview = false;
    syncCycle(); render();
    toast('已删除笔记「'+(removed.title||'无标题')+'」，进回收站','撤销',function(){
      var i2 = -1;
      TRASH_NOTES.forEach(function(n,i){ if(n.id===removed.id) i2 = i; });
      if(i2<0) return;
      pushHistory();
      var back = TRASH_NOTES.splice(i2,1)[0];
      delete back.deletedAt;
      NOTES.splice(Math.min(idx, NOTES.length), 0, back);
      syncCycle(); render();
    });
  });
  var noteTitle = byId('note-title'), noteBody = byId('note-body');
  function bindNote(el, key){
    if(!el) return;
    el.addEventListener('input', function(){
      var n = findNote(state.noteId); if(!n) return;
      if(noteHistArmed){
        pushHistory(); noteHistArmed = false;
        spaceQueryAll('.js-undo').forEach(function(b){ b.disabled = false; });
      }
      n[key] = el.value; n.time = '刚刚';
      if(state.noteJustCreated===n.id && (n.title.trim() || n.body.trim()))
        state.noteJustCreated = null;
      var sv = byId('note-saved');
      if(sv) sv.textContent = (hubConfigured() ? '同步中… · ' : '本机 · ')+n.body.length+' 字';
      syncCycle();
      setTimeout(function(){
        var s2 = byId('note-saved');
        if(s2 && hubConfigured())
          s2.textContent = n.body.length+' 字';
      }, 800);
    });
  }
  bindNote(noteTitle,'title'); bindNote(noteBody,'body');

  /* downloads panel */
  function dl(id){ for(var i=0;i<DOWNLOADS.length;i++) if(DOWNLOADS[i].id===id) return DOWNLOADS[i]; return null; }
  on('[data-dl-open]','click',function(el){ toast('已打开「'+dl(el.getAttribute('data-dl-open')).name+'」'); });
  on('[data-dl-del]','click',function(el){
    var id = el.getAttribute('data-dl-del'), idx = -1;
    DOWNLOADS.forEach(function(d,i){ if(d.id===id) idx=i; });
    var removed = DOWNLOADS.splice(idx,1)[0];
    render();
    toast('已删除下载记录','撤销',function(){
      DOWNLOADS.splice(Math.min(idx,DOWNLOADS.length),0,removed); render();
    });
  });
  click('dl-folder', function(){ toast('已打开下载目录 ~/Downloads/Stack'); });
  click('dl-clear', function(){
    var kept = DOWNLOADS.filter(function(d){return d.state!=='done';});
    var removedCount = DOWNLOADS.length-kept.length;
    DOWNLOADS = kept; render();
    toast('已清除 '+removedCount+' 条已完成记录');
  });

  /* settings */
  click('settings-close', function(){ state.settings = false; render(); });
  var scrim = byId('scrim');
  if(scrim && !markBound(scrim,'scrim-click')) scrim.addEventListener('click', function(e){
    if(e.target===scrim){ state.settings = false; render(); }
  });
  on('[data-set-cat]','click',function(el){
    state.setCat = el.getAttribute('data-set-cat'); state.setQuery = '';
    state.setPaneAnim = true; render(); resetSetPane();
  });
  /* clicking anywhere on a checkbox row toggles it, like the native page */
  on('.set-modal .set-row.has-check','click',function(el, e){
    if(e.target.closest && e.target.closest('[data-switch]')) return;
    var box = el.querySelector('[data-switch]');
    if(box) box.click();
  });
  on('[data-switch]','click',function(el){
    var key = el.getAttribute('data-switch');
    SETTINGS[key] = !SETTINGS[key];
    el.classList.toggle('on', !!SETTINGS[key]);
    if(el.classList.contains('set-check')) el.setAttribute('aria-checked', !!SETTINGS[key]);
    if(key==='reduceMotion') app.classList.toggle('reduce-motion', !!SETTINGS[key]);
    if(key==='perfMode') app.classList.toggle('perf', !!SETTINGS.perfMode);
    if(key==='badge') render();
  });
  /* settings > appearance: per-platform left-rail visibility */
  function toggleRailPlatform(id){
    setRailPlatform(id, !railShown(id));
    render();
  }
  on('[data-rail-toggle]','click',function(el){
    toggleRailPlatform(el.getAttribute('data-rail-toggle'));
  });
  on('[data-rail-row]','click',function(el, e){
    if(e.target.closest && e.target.closest('[data-rail-toggle]')) return;
    toggleRailPlatform(el.getAttribute('data-rail-row'));
  });
  on('[data-set-nav]','click',function(el){
    var nav = el.getAttribute('data-set-nav');
    if(nav==='test-all'){ state.settings=false; state.view='pools'; render(); testNodes(null); return; }
    if(nav==='downloads'){ state.settings=false; state.panel='dl'; state.drawer=false; render(); return; }
    state.settings = false; state.view = nav; render();
  });
  click('backup-export', function(){
    var data = JSON.stringify({app:'Stack',version:'2.4.1',exportedAt:new Date().toISOString(),
      accounts:ACCOUNTS.map(function(a){return {name:a.name,platform:prov(a.prov).label,email:a.email,proxy:proxyLabel(a.proxy)};}),
      nodes:NODES.map(function(n){return {name:n.name,proto:n.proto,host:n.host,port:n.port};}),
      settings:(function(){ var c={}; Object.keys(SETTINGS).forEach(function(k){
        if(['feishuWebhook','hubToken','relayToken'].indexOf(k)<0) c[k]=SETTINGS[k]; }); return c; })()}, null, 2);
    var blob = new Blob([data], {type:'application/json'});
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url; link.download = 'Stack备份.maam';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
    DOWNLOADS.unshift({id:uid('d'), name:'Stack备份.maam', size:Math.max(1,Math.round(data.length/102.4)/10)+' KB',
      pct:100, state:'done', from:'备份迁移'});
    toast('.maam 备份已导出');
  });
  click('backup-import', function(){ var f = byId('backup-file'); if(f) f.click(); });
  var backupFile = byId('backup-file');
  if(backupFile) backupFile.addEventListener('change', function(){
    if(!backupFile.files.length) return;
    var name = backupFile.files[0].name;
    toast('已读取「'+name+'」，校验通过，恢复完成');
    SETTINGS.lastBackup = '刚刚';
  });
  click('template-open', function(){
    state.settings = false; state.modal = {type:'templates'}; render();
  });
  click('site-open', function(){
    state.settings = false; state.modal = {type:'siteRules'}; render();
  });
  click('dl-open-panel', function(){
    state.settings = false; state.panel = 'dl'; state.drawer = false; render();
  });

  /* segments (generic) */
  app.querySelectorAll('.seg').forEach(function(seg){
    seg.querySelectorAll('button').forEach(function(b){
      b.addEventListener('click', function(){
        var id = seg.getAttribute('data-seg'), val = b.getAttribute('data-seg-val');
        seg.querySelectorAll('button').forEach(function(x){ x.classList.remove('on'); });
        b.classList.add('on'); positionSegThumbs();
        if(id==='theme'){
          state.themeMode = val;
          state.theme = val==='auto'
            ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : val;
          app.setAttribute('data-theme', state.theme);
          app.querySelectorAll('[data-theme-set]').forEach(function(x){
            x.classList.toggle('on', x.getAttribute('data-theme-set')===state.themeMode);
          });
          positionSegThumbs();
        } else if(id==='density'){ SETTINGS.density = val; app.setAttribute('data-density', val); }
        else if(id==='fontSize'){ SETTINGS.fontSize = val; app.setAttribute('data-font', val); }
        else if(id==='language'){ SETTINGS.language = val; if(val==='en') toast('English 界面将在重启后生效（演示）'); }
        else if(id==='new-login' && state.modal){
          state.modal.login = val;
          var w = byId('new-cookie-wrap'); if(w) w.style.display = val==='cookie'?'':'none';
          var c = byId('new-create'); if(c) c.textContent = val==='cookie'?'创建账号':'创建并登录';
        }
        else if(id==='node-proto' && state.modal){ state.modal.proto = val; }
        else if(id==='node-tz' && state.modal){ state.modal.tzVal = val; }
        else if(SETTINGS.hasOwnProperty(id)){ SETTINGS[id] = val; }
      });
    });
  });

  /* settings: real items */
  var setSearch = byId('set-search');
  if(setSearch && !markBound(setSearch,'set-search-input')) setSearch.addEventListener('input', function(){
    state.setQuery = setSearch.value; render(); resetSetPane();
  });
  click('set-search-clear', function(){
    state.setQuery = ''; render(); resetSetPane();
    var si = byId('set-search'); if(si) si.focus();
  });
  click('settings-cancel', function(){ state.settings = false; state.setQuery=''; render(); });
  click('settings-save', function(){
    state.settings = false; state.setQuery = ''; render();
    toast('设置已保存');
  });
  on('[data-dd-key]','click',function(el){
    var key = el.getAttribute('data-dd-key');
    openDd(el, DD_OPTS[key]||[], el.getAttribute('data-dd-val'), function(val, label){
      SETTINGS[key] = val;
      el.setAttribute('data-dd-val', val);
      el.querySelector('.dd-val').textContent = label;
      if(key==='language' && val==='en') toast('English 界面将在重启后生效（演示）');
      if(key==='translationEngine') render();
    });
  });
  on('[data-dd-proxy]','click',function(el){
    openDd(el, DD_OPTS.newProxy||[], el.getAttribute('data-dd-val'), function(val, label){
      if(state.modal) state.modal.proxy = val;
      el.setAttribute('data-dd-val', val);
      el.querySelector('.dd-val').textContent = label;
    });
  });
  on('[data-set-input]','input',function(el){
    var key = el.getAttribute('data-set-input');
    SETTINGS[key] = el.type==='number' ? (parseInt(el.value,10)||0) : el.value;
  });
  on('[data-set-range]','input',function(el){
    var key = el.getAttribute('data-set-range');
    SETTINGS[key] = parseInt(el.value,10);
    el.style.setProperty('--p',
      ((el.value - el.min) / (el.max - el.min) * 100) + '%');
    var lab = app.querySelector('[data-range-val="'+key+'"]');
    if(lab) lab.textContent = el.value + el.getAttribute('data-range-unit');
    if(key==='glassBlur') app.style.setProperty('--glass-blur', el.value+'px');
    /* uiZoom 真缩放由适配层 input 监听处理 */
  });
  on('[data-preset-for]','click',function(el){
    var key = el.getAttribute('data-preset-for'), val = el.getAttribute('data-preset-val');
    SETTINGS[key] = /^-?\d+$/.test(val) ? parseInt(val,10) : val;
    render();
  });
  click('dl-dir-pick', function(){
    var dirs = ['~/Downloads/Stack','~/Documents/Stack 下载','/Volumes/Data/Stack'];
    var i = dirs.indexOf(SETTINGS.downloadDir);
    SETTINGS.downloadDir = dirs[(i+1)%dirs.length];
    render(); toast('下载位置：'+SETTINGS.downloadDir);
  });
  click('dl-dir-reset', function(){
    SETTINGS.downloadDir = '~/Downloads/Stack'; render(); toast('已恢复默认下载位置');
  });
  function playTone(preset){
    try{
      var AC = window.AudioContext || window.webkitAudioContext;
      if(!AC) return;
      var ctx = playTone.ctx || (playTone.ctx = new AC());
      if(ctx.state==='suspended') ctx.resume();
      var freq = {crystal:1568,pop:880,marimba:659,piano:523}[preset]||880;
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = preset==='pop' ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      gain.gain.value = Math.max(0.02, SETTINGS.soundVolume/100*0.22);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime+0.55);
      osc.stop(ctx.currentTime+0.6);
    }catch(e){}
  }
  click('test-notify', function(){
    playTone(SETTINGS.soundPreset);
    toast('测试通知：Muse 主号 已回复');
  });
  on('[data-sound-preset]','click',function(el){
    SETTINGS.soundPreset = el.getAttribute('data-sound-preset');
    SETTINGS.customSound = '';
    render(); playTone(SETTINGS.soundPreset);
  });
  click('sound-preview', function(){
    playTone(SETTINGS.soundPreset);
    toast(SETTINGS.customSound ? '试听自定义音效：'+SETTINGS.customSound : '试听内置音效');
  });
  click('sound-pick', function(){ var f = byId('sound-file'); if(f) f.click(); });
  var soundFile = byId('sound-file');
  if(soundFile) soundFile.addEventListener('change', function(){
    if(!soundFile.files.length) return;
    SETTINGS.customSound = soundFile.files[0].name;
    render(); toast('已设为自定义提示音：'+SETTINGS.customSound);
  });
  click('sound-clear', function(){
    SETTINGS.customSound = ''; render(); toast('已恢复默认提示音');
  });
  click('feishu-show', function(){ state.showFeishu = !state.showFeishu; render(); });
  click('feishu-test', function(){
    if(!SETTINGS.feishuNotify){ toast('先打开飞书通知开关'); return; }
    if(SETTINGS.feishuWebhook.indexOf('https://open.feishu.cn/')!==0){
      toast('Webhook 需为 open.feishu.cn 地址'); return;
    }
    var b = this; b.disabled = true; b.textContent = '发送中…';
    setTimeout(function(){ render(); toast('测试消息已发到飞书群'); }, 800);
  });
  function copyText(text, msg){
    var done = function(){ toast(msg); };
    if(navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(done, done);
    else done();
  }
  function downloadText(name, text, type){
    var blob = new Blob([text], {type:type||'text/plain'});
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
  }
  click('hub-show', function(){ state.showHub = !state.showHub; render(); });
  click('hub-test', function(){
    if(!SETTINGS.hubUrl || !SETTINGS.hubToken){ toast('先填资源中心地址与身份令牌'); return; }
    var b = this; b.disabled = true; b.textContent = '连接中…';
    setTimeout(function(){ state.syncState='synced'; state.syncTime=nowTime(); state.unsynced=0; render(); toast('资源中心连接正常，笔记权限已开启'); }, 800);
  });
  click('hub-save', function(){
    if(!SETTINGS.hubUrl && !SETTINGS.hubToken){
      render(); toast('已停用资源中心同步，本地待办/笔记保留'); return;
    }
    if(!SETTINGS.hubUrl || !SETTINGS.hubToken){ toast('地址与令牌要同时填写'); return; }
    render(); syncCycle(); toast('已保存，待办/笔记开始同步');
  });
  function diagText(){
    return 'Stack脱敏日志 · '+new Date().toLocaleString()+'\n'+
      '版本 v2.4.1 · 平台 '+(navigator.platform||'web')+'\n'+
      '账号 '+ACCOUNTS.length+' 个 · 代理节点 '+NODES.length+' 个 · 已绑代理账号 '+ACCOUNTS.filter(function(a){return a.proxy&&a.proxy!=='direct';}).length+' 个\n'+
      '在线会话 '+state.openIds.length+' 个 · 额度检测间隔 '+SETTINGS.syncIntervalMin+' 分钟\n'+
      (SETTINGS.diagSummary ? '问题简述：'+SETTINGS.diagSummary+'\n' : '')+
      'Cookie / Token / 密钥 / 邮箱 / 手机号：已剥离\n'+
      '[info] 在线会话运行正常，额度检测完成\n[info] 代理测速完成，平均延迟正常';
  }
  click('diag-preview', function(){
    state.diagPreview = diagText(); render();
  });
  click('diag-export', function(){
    state.diagReportId = 'DH-'+Date.now().toString(36).toUpperCase();
    downloadText('Stack脱敏日志.txt', diagText()+'\n工单号：'+state.diagReportId);
    render(); toast('脱敏日志已导出，工单号 '+state.diagReportId);
  });
  click('diag-copy', function(){ copyText(state.diagReportId, '工单号已复制'); });

  /* modals */
  on('[data-modal-close]','click',function(){
    state.modal = null; stopVoiceTimer(); render();
  });
  var modalScrim = byId('modal-scrim');
  if(modalScrim && !markBound(modalScrim,'modal-scrim-click')) modalScrim.addEventListener('click', function(e){
    if(e.target===modalScrim){ state.modal = null; stopVoiceTimer(); render(); }
  });
  click('confirm-ok', function(){
    var fn = state.modal && state.modal.fn;
    if(fn) fn();
  });
  /* account modal */
  on('[data-acc-tab]','click',function(el){
    if(state.modal){
      var m = state.modal;
      if(byId('acc-name')) m.nameVal = byId('acc-name').value;
      if(byId('acc-email')) m.emailVal = byId('acc-email').value;
      if(byId('acc-note')) m.noteVal = byId('acc-note').value;
      if(byId('acc-cookie')) m.cookieVal = byId('acc-cookie').value;
      if(byId('acc-front')) m.frontLink = byId('acc-front').value;
      m.tab = el.getAttribute('data-acc-tab'); render();
    }
  });
  on('[data-proxy-pick]','click',function(el){
    if(state.modal) state.modal.proxyPick = el.getAttribute('data-proxy-pick');
    app.querySelectorAll('[data-proxy-pick]').forEach(function(r){
      r.classList.toggle('on', r===el);
    });
  });
  on('[data-avatar-color]','click',function(el){
    if(state.modal) state.modal.color = el.getAttribute('data-avatar-color');
    app.querySelectorAll('[data-avatar-color]').forEach(function(x){
      x.classList.toggle('on', x===el);
    });
    var pv = app.querySelector('.modal .acc-head .avatar');
    if(pv && state.modal) pv.style.background = state.modal.color;
  });
  click('avatar-save', function(){
    var a = acc(state.modal.id);
    if(state.modal.color) a.color = state.modal.color;
    var lv = ((byId('avatar-letter')||{}).value||'').trim();
    if(lv) a.letter = lv.slice(0,2);
    state.modal = null; render(); toast('头像已更新');
  });
  on('[data-tz-pick]','click',function(el){
    var a = acc(state.modal.id);
    a.tz = el.getAttribute('data-tz-pick');
    state.modal = null; render(); toast('时区已设为 '+a.tz);
  });
  on('[data-kb-toggle]','click',function(el){
    var g = acc(state.modal.id);
    var f = (g.kb||[]).filter(function(x){return x.id===el.getAttribute('data-kb-toggle');})[0];
    if(f){ f.on = !f.on; el.classList.toggle('on', f.on); render(); }
  });
  on('[data-lib-del]','click',function(el){
    var g = acc(state.modal.id), id = el.getAttribute('data-lib-del');
    if(state.modal.lib==='kb') g.kb = (g.kb||[]).filter(function(x){return x.id!==id;});
    else g.files = (g.files||[]).filter(function(x){return x.id!==id;});
    render(); toast('已移除');
  });
  click('lib-add', function(){
    var g = acc(state.modal.id);
    if(state.modal.lib==='kb'){
      g.kb = g.kb||[];
      g.kb.push({id:uid('kb'), name:'新文档 '+(g.kb.length+1)+'.md', size:'8 KB', time:'刚刚', on:true});
      render(); toast('已添加知识库文档');
    } else {
      g.files = g.files||[];
      g.files.push({id:uid('gf'), name:'附件 '+(g.files.length+1)+'.pdf', size:'320 KB', time:'刚刚', from:'我'});
      render(); toast('附件已上传到群里');
    }
  });
  on('[data-template-use]','click',function(el){
    var t = TEMPLATES.filter(function(x){return x.id===el.getAttribute('data-template-use');})[0];
    if(!t) return;
    state.drafts[state.activeId] = t.body;
    state.modal = null; state.view = 'chats'; state.stageOpen = true; render();
    var c = byId('composer'); if(c){ c.focus(); c.setSelectionRange(c.value.length, c.value.length); }
    toast('模板已插入输入框');
  });
  on('[data-template-del]','click',function(el){
    var id = el.getAttribute('data-template-del');
    TEMPLATES = TEMPLATES.filter(function(x){return x.id!==id;});
    render(); toast('模板已删除');
  });
  click('template-add', function(){
    var name = ((byId('template-name')||{}).value||'').trim();
    var body = ((byId('template-body')||{}).value||'').trim();
    if(!name || !body){ toast('名称和内容都要填'); return; }
    TEMPLATES.push({id:uid('tp'), name:name, body:body});
    render(); toast('已添加模板「'+name+'」');
  });
  on('[data-site-toggle]','click',function(el){
    var r = SITE_RULES.filter(function(x){return x.id===el.getAttribute('data-site-toggle');})[0];
    if(r){ r.on = !r.on; el.classList.toggle('on', r.on); }
  });
  click('site-add', function(){
    var site = ((byId('site-new')||{}).value||'').trim();
    if(!site){ toast('先填站点域名'); return; }
    SITE_RULES.push({id:uid('sr'), site:site, rule:'回复完成检测', on:true});
    render(); toast('已添加 '+site+' 的适配规则');
  });
  on('#acc-front','input',function(el){ if(state.modal) state.modal.frontLink = el.value; });
  on('[data-front-local]','click',function(el){
    var m = state.modal; if(!m) return;
    var p = el.getAttribute('data-front-local');
    m.frontLink = p.toLowerCase()+'://127.0.0.1:7890';
    m.frontStatus = {cls:'ok', text:'已填本地端口：'+p+' · 127.0.0.1:7890，点保存后生效。'};
    render();
  });
  click('front-parse', function(){
    var m = state.modal; if(!m) return;
    m.frontLink = (byId('acc-front')||{}).value || '';
    var p = parseNodeLink(m.frontLink);
    m.frontStatus = p
      ? {cls:'ok', text:'已解析：'+p.name+'（'+p.proto+' · '+p.host+':'+p.port+'），点保存后生效。'}
      : {cls:'err', text:'这条链接没解析出来，检查一下是不是完整的节点链接（vless / ss / trojan / socks5 等），本地端口可裸写 127.0.0.1:7890。'};
    render();
  });
  click('front-clear', function(){
    var m = state.modal; if(!m) return;
    m.frontLink = '';
    m.frontStatus = {cls:'', text:'已清空，点保存后这个账号不再走前置代理。'};
    render();
  });
  click('acc-save', function(){
    var m = state.modal, a = acc(m.id);
    var frontEl = byId('acc-front');
    var frontVal = (frontEl ? frontEl.value : (m.frontLink||'')).trim();
    var frontParsed = null;
    if(frontVal){
      frontParsed = parseNodeLink(frontVal);
      if(!frontParsed){
        m.frontLink = frontVal;
        m.frontStatus = {cls:'err', text:'前置代理链接无法识别，改好或清空后再保存。'};
        m.tab = 'proxy'; render();
        toast('前置代理链接无法识别');
        return;
      }
    }
    var nameEl = byId('acc-name'), emailEl = byId('acc-email'), noteEl = byId('acc-note');
    var nameVal = nameEl ? nameEl.value : (m.nameVal||'');
    if(nameVal.trim()){
      a.name = nameVal.trim();
      a.letter = a.prov==='group' ? '群' : a.name.slice(0,1);
    }
    if(emailEl) a.email = emailEl.value.trim(); else if(m.emailVal!=null) a.email = m.emailVal.trim();
    if(noteEl) a.note = noteEl.value.trim(); else if(m.noteVal!=null) a.note = m.noteVal.trim();
    if(m.proxyPick) a.proxy = m.proxyPick;
    a.frontProxy = frontParsed
      ? {link:frontVal, name:frontParsed.name, proto:frontParsed.proto,
         host:frontParsed.host, port:frontParsed.port}
      : null;
    var cookieEl = byId('acc-cookie');
    var cookieVal = cookieEl ? cookieEl.value : (m.cookieVal||'');
    if(cookieVal.trim()){
      a.cookie = cookieVal.trim();
      if(a.state==='offline' && a.cookie.indexOf('••')<0){
        a.state = 'online'; a.preview = '登录态已恢复'; a.tagCls = 'web';
      }
    }
    state.modal = null; render();
    toast('已保存「'+a.name+'」的设置');
  });
  click('cookie-copy', function(){
    var el = byId('acc-cookie');
    var done = function(){ toast('Cookie 已复制'); };
    if(el && navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(el.value).then(done, done);
    else done();
  });
  click('cookie-import', function(){
    var el = byId('acc-cookie');
    function fill(v){
      if(el) el.value = v || 'sessionKey=sk-EXAMPLE-ONLY••••; cf_clearance=••••';
      toast('已从剪贴板导入，点保存生效');
    }
    if(navigator.clipboard && navigator.clipboard.readText)
      navigator.clipboard.readText().then(fill, function(){ fill(''); });
    else fill('');
  });
  click('cookie-clear', function(){
    var a = acc(state.modal.id);
    confirmModal('清除登录态','清除后「'+a.name+'」需要重新登录，会话记录保留。','清除',true,function(){
      a.state = 'offline'; a.preview = '登录态失效，请重登'; a.cookie = '';
      if(a.tagCls==='web') a.tagCls = 'warn';
      state.modal = null; render(); toast('已清除「'+a.name+'」的登录态');
    });
  });
  /* new account */
  on('[data-new-prov]','click',function(el){
    var m = state.modal;
    var nameEl = byId('new-name'), emailEl = byId('new-email');
    if(nameEl) m.name = nameEl.value;
    if(emailEl) m.email = emailEl.value;
    m.prov = el.getAttribute('data-new-prov');
    render();
  });
  click('new-create', function(){
    var m = state.modal;
    var name = (byId('new-name')||{}).value || '';
    name = name.trim();
    var isCustom = m.prov==='custom';
    var p = isCustom ? {label:'自定义站点', color:'#64748b', letter:'自'} : prov(m.prov);
    if(!name) name = p.label+' 新账号';
    var email = byId('new-email') ? byId('new-email').value.trim() : '';
    var url = byId('new-url') ? byId('new-url').value.trim() : '';
    var proxy = byId('new-proxy') ? byId('new-proxy').getAttribute('data-dd-val') : 'direct';
    var isExt = m.prov==='ext';
    var a = {
      id:uid('a'), prov:isCustom?'ext':m.prov, name:name,
      tag:isCustom?'自定义站点':isExt?(/^https?:\/\//.test(email)?'API':'CLI'):p.label+' · 网页',
      tagCls:(isCustom||isExt)?'ext':'web',
      color:p.color, letter:name.slice(0,1), state:'online', unread:0, pinned:false,
      time:'刚刚', email:email||url||'未绑定', proxy:proxy, tz:'Asia/Shanghai', lastAct:Date.now(),
      preview:isExt?'已就绪，等待输入':'账号已创建，点击开始对话', quota:null
    };
    ACCOUNTS.push(a);
    CHATS[a.id] = [['ai','','你好，我是 '+name+'。有什么可以帮你？']];
    state.modal = null;
    openChat(a.id);
    toast(isExt ? '已创建「'+name+'」，连接正常' : m.login==='cookie' ? '已用 Cookie 创建「'+name+'」，处于登录状态' : '已创建「'+name+'」并完成登录');
  });
  /* new group */
  on('[data-newgroup-member]','click',function(el){
    var m = state.modal, id = el.getAttribute('data-newgroup-member');
    m.members = m.members||[];
    var i = m.members.indexOf(id);
    if(i>=0) m.members.splice(i,1); else m.members.push(id);
    var nameEl = byId('group-name'); if(nameEl) m.name = nameEl.value;
    render();
  });
  click('group-create', function(){
    var m = state.modal;
    if(!m.members || !m.members.length){ toast('先选至少一位成员'); return; }
    var name = ((byId('group-name')||{}).value||'').trim() || '多 AI 群聊';
    var a = {
      id:uid('g'), prov:'group', name:name, tag:'群('+m.members.length+')', tagCls:'group',
      color:'linear-gradient(135deg,#07c160,#059669)', letter:'群', state:'online', unread:0,
      pinned:false, time:'刚刚', email:'', proxy:'direct', lastAct:Date.now(),
      members:m.members.slice(), kb:[], files:[],
      preview:'群聊已创建，发一条消息试试', quota:null
    };
    ACCOUNTS.unshift(a);
    CHATS[a.id] = [['ai','Muse','群聊建好了。你发一条，我们各自回复。']];
    state.modal = null;
    openChat(a.id);
    toast('已创建群聊「'+name+'」');
  });
  /* node modal */
  on('#node-link','input',function(el){ if(state.modal) state.modal.linkVal = el.value; });
  on('#node-name','input',function(el){ if(state.modal) state.modal.nameVal = el.value; });
  on('#node-host','input',function(el){ if(state.modal) state.modal.hostVal = el.value; });
  on('#node-port','input',function(el){ if(state.modal) state.modal.portVal = el.value; });
  on('#node-user','input',function(el){ if(state.modal) state.modal.userVal = el.value; });
  on('#node-pass','input',function(el){ if(state.modal) state.modal.passVal = el.value; });
  click('node-link-parse', function(){
    var m = state.modal; if(!m) return;
    m.linkVal = (byId('node-link')||{}).value || '';
    m.nameVal = (byId('node-name')||{}).value || '';
    m.hostVal = (byId('node-host')||{}).value || '';
    m.portVal = (byId('node-port')||{}).value || '';
    m.userVal = (byId('node-user')||{}).value || '';
    m.passVal = (byId('node-pass')||{}).value || '';
    var p = parseNodeLink(m.linkVal);
    if(!p){
      m.linkStatus = {cls:'err', text:'这条链接没解析出来，检查一下是不是完整的节点链接（vless / ss / trojan 等），本地端口可裸写 127.0.0.1:7890。'};
      render();
    } else {
      m.nameVal = p.name; m.hostVal = p.host; m.portVal = String(p.port);
      m.userVal = p.user||''; m.passVal = p.pass||'';
      m.proto = p.proto;
      if(isLocalHost(p.host)){
        resolveLocalIntoStatus(m, p.proto, p.host, p.port,
          localProxyLink(p.proto, p.host, p.port, p.user, p.pass),
          '已解析本地端口：'+p.proto+' · '+p.host+':'+p.port, '，确认无误后保存。');
      } else {
        m.linkStatus = {cls:'ok', text:'已解析：'+p.proto+' · '+p.host+':'+p.port+'，确认无误后保存。'};
      }
      render();
    }
  });
  click('node-bypass', function(){
    if(state.modal) state.modal.bypassVal = !state.modal.bypassVal;
    this.classList.toggle('on', !!(state.modal && state.modal.bypassVal));
  });
  click('node-save', function(){
    var m = state.modal;
    var name = ((byId('node-name')||{}).value||'').trim();
    var host = ((byId('node-host')||{}).value||'').trim();
    var port = parseInt((byId('node-port')||{}).value, 10);
    if(!name || !host || !port){ toast('名称、服务器地址和端口都要填'); return; }
    var colors = ['#07c160','#4285f4','#7c5cff','#f59e0b','#6366f1','#0ea5e9'];
    var linkVal = ((byId('node-link')||{}).value||'').trim();
    if(m.id){
      var n = node(m.id);
      n.name = name; n.host = host; n.port = port;
      n.proto = m.proto||n.proto;
      n.region = isLocalHost(host) ? '本地' : (guessRegion(name) || n.region);
      n.color = regionColor(n.region, name);
      n.link = linkVal;
      n.user = (byId('node-user')||{}).value||''; n.pass = (byId('node-pass')||{}).value||'';
      if(m.tzVal) n.tz = m.tzVal;
      if(m.bypassVal!=null) n.bypassTun = !!m.bypassVal;
      state.modal = null; render();
      toast('已保存节点「'+name+'」');
    } else {
      var region = isLocalHost(host) ? '本地'
        : (guessRegion(name) || name.slice(0,2).toUpperCase());
      var nn = {id:uid('n'), name:name, region:region, proto:m.proto||'SOCKS5', host:host, port:port,
        latency:null, state:'online', color:regionColor(region, name), enabled:true,
        source:linkVal ? 'manual' : undefined, link:linkVal,
        tz:m.tzVal||REGION_TZ[region]||'Asia/Shanghai', bypassTun:!!m.bypassVal,
        user:(byId('node-user')||{}).value||'', pass:(byId('node-pass')||{}).value||''};
      NODES.push(nn);
      state.modal = null; state.view = 'pools'; render();
      testNodes([nn.id], '节点「'+name+'」已添加并测速');
    }
  });
  /* import subscription / node links */
  on('#imp-name','input',function(el){ if(state.modal) state.modal.name = el.value; });
  on('#imp-sub-text','input',function(el){ if(state.modal) state.modal.subText = el.value; });
  on('#imp-links-text','input',function(el){ if(state.modal) state.modal.linksText = el.value; });
  on('[data-import-tab]','click',function(el){
    var m = state.modal; if(!m) return;
    captureImportInputs(m);
    m.tab = el.getAttribute('data-import-tab');
    m.preview = null; m.parseError = '';
    if(m.tab==='links') m.existingSubId = null;
    render();
  });
  click('imp-sample', function(){
    var m = state.modal; if(!m) return;
    captureImportInputs(m);
    if((m.tab||'sub')==='links'){
      m.linksText = 'vless://3f8a1c2e-0000-4000-8000-000000000101@hk1.example.net:443?security=tls#香港 01 · IEPL\n'+
        'ss://YWVzLTI1Ni1nY206ZGVtby1wYXNz@jp1.example.net:8388#东京 01\n'+
        'trojan://demo-pass@sg1.example.net:8443#新加坡 01 · 中转';
    } else {
      m.subText = 'https://sub2.example.net/api/v1/client/subscribe?token=demo-token';
      if(!m.name) m.name = '示例机场二号';
    }
    runImportParse(m, true);
    render();
  });
  click('imp-parse', function(){
    var m = state.modal; if(!m) return;
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin-ic">'+ICON.refresh.replace('class="ic"','class="ic" style="width:14px;height:14px"')+'</span>解析中…';
    setTimeout(function(){
      if(state.modal!==m) return;
      runImportParse(m);
      render();
      if(m.preview) toast('解析到 '+m.preview.length+' 个节点，勾选要启用的');
    }, 550);
  });
  function refreshImpCount(m){
    var sel = m.preview.filter(function(x){ return x.sel; }).length;
    var c = byId('imp-count');
    if(c) c.textContent = '解析到 '+m.preview.length+' 个节点 · 已选 '+sel;
    var ok = byId('imp-confirm');
    if(ok){
      ok.disabled = !m.existingSubId && !sel;
      ok.textContent = m.existingSubId ? '应用更新' : '导入所选节点'+(sel?'（'+sel+'）':'');
    }
  }
  on('[data-imp-row]','click',function(el){
    var m = state.modal; if(!m || !m.preview) return;
    var x = m.preview[+el.getAttribute('data-imp-row')];
    if(!x || x.dup) return;
    x.sel = !x.sel;
    el.classList.toggle('on', x.sel);
    refreshImpCount(m);
  });
  click('imp-all', function(){
    var m = state.modal; if(!m || !m.preview) return;
    m.preview.forEach(function(x){ if(!x.dup) x.sel = true; });
    app.querySelectorAll('[data-imp-row]').forEach(function(r,i){
      r.classList.toggle('on', !!m.preview[i].sel);
    });
    refreshImpCount(m);
  });
  click('imp-none', function(){
    var m = state.modal; if(!m || !m.preview) return;
    m.preview.forEach(function(x){ x.sel = false; });
    app.querySelectorAll('[data-imp-row]').forEach(function(r){ r.classList.remove('on'); });
    refreshImpCount(m);
  });
  click('imp-confirm', function(){
    var m = state.modal; if(!m || !m.preview) return;
    captureImportInputs(m);
    applyImport(m);
  });

  /* relogin */
  on('[data-login-tab]','click',function(el){
    if(state.modal){ state.modal.tab = el.getAttribute('data-login-tab'); render(); }
  });
  click('login-go', function(){
    var a = acc(state.modal.id), b = this;
    b.disabled = true; b.textContent = '登录中…';
    setTimeout(function(){
      a.state = 'online'; a.preview = '登录态已恢复'; a.tagCls = 'web'; a.time = '刚刚';
      if(!CHATS[a.id]) CHATS[a.id] = [];
      CHATS[a.id].push(['ai','','重新登录成功，之前的会话都在。']);
      state.modal = null;
      openChat(a.id);
      toast('「'+a.name+'」已恢复登录');
    }, 900);
  });
  /* attach / image / voice */
  on('[data-send-file]','click',function(el){
    var name = el.getAttribute('data-send-file');
    var ga = acc(state.activeId);
    if(ga.prov==='group'){
      ga.files = ga.files||[];
      ga.files.unshift({id:uid('gf'), name:name, size:el.getAttribute('data-file-size'),
        time:'刚刚', from:'我'});
    }
    DOWNLOADS.unshift({id:uid('d'), name:name, size:el.getAttribute('data-file-size'),
      pct:100, state:'done', from:acc(state.activeId).name});
    sendChatMessage('file', name, el.getAttribute('data-file-ext'), el.getAttribute('data-file-size'));
  });
  on('[data-send-image]','click',function(el){
    sendChatMessage('image', '', el.getAttribute('data-send-image'));
  });
  click('voice-send', function(){
    var sec = Math.max(1, voiceSec);
    stopVoiceTimer();
    sendChatMessage('voice', Math.floor(sec/60)+':'+('0'+(sec%60)).slice(-2));
  });

  /* command palette */
  var cmdInput = byId('cmd-input');
  if(cmdInput && !markBound(cmdInput,'cmd-input')){
    cmdInput.addEventListener('input', function(){
      state.cmdQuery = cmdInput.value; state.cmdIndex = 0;
      byId('cmd-list').innerHTML = cmdListHtml();
      bindCmdItems();
    });
    cmdInput.addEventListener('keydown', function(e){
      var items = cmdItems();
      if(e.key==='ArrowDown' || e.key==='ArrowUp'){
        e.preventDefault();
        state.cmdIndex = Math.max(0, Math.min(items.length-1,
          state.cmdIndex + (e.key==='ArrowDown'?1:-1)));
        byId('cmd-list').innerHTML = cmdListHtml();
        bindCmdItems();
        var onEl = spaceQuery('.cmd-item.on');
        if(onEl) onEl.scrollIntoView({block:'nearest'});
      } else if(e.key==='Enter'){
        e.preventDefault();
        if(items[state.cmdIndex]) runPaletteCmd(items[state.cmdIndex].id);
      }
    });
  }
  function bindCmdItems(){
    app.querySelectorAll('[data-cmd-item]').forEach(function(el){
      if(markBound(el,'cmd-item')) return;
      el.addEventListener('click', function(){ runPaletteCmd(el.getAttribute('data-cmd-item')); });
      el.addEventListener('mouseenter', function(){
        var idx = +el.getAttribute('data-cmd-idx');
        if(idx!==state.cmdIndex){
          state.cmdIndex = idx;
          app.querySelectorAll('.cmd-item').forEach(function(x,i){
            x.classList.toggle('on', i===idx);
          });
        }
      });
    });
  }
  bindCmdItems();
  var cmdScrim = byId('cmd-scrim');
  if(cmdScrim && !markBound(cmdScrim,'cmd-scrim-click')) cmdScrim.addEventListener('click', function(e){
    if(e.target===cmdScrim){
      state.cmdQuery='';
      if(FLOAT_KIND==='command') closeStackFloat();
      else { state.cmd = false; render(); }
    }
  });
}

/* ---------------- global ---------------- */
document.addEventListener('click', function(e){
  /* a click that re-rendered its own panel detaches the target before the
     event bubbles here; that is not an outside click */
  if(!document.contains(e.target)) return;
  var need = false;
  if(state.plus && !e.target.closest('#plus-menu') && !e.target.closest('#plus-btn')){
    state.plus = false;
    var m = spaceById('plus-menu');
    if(m) m.classList.remove('open');
  }
  /* left-column panels stay until their toggle / a rail icon:
     clicking the stage does not close them */
  if(need) render();
});
document.addEventListener('keydown', function(e){
  var tag = (e.target.tagName||'').toLowerCase();
  var typing = tag==='input' || tag==='textarea' || tag==='select';
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k'){
    e.preventDefault();
    state.cmdQuery = ''; state.cmdIndex = 0;
    if(FLOAT_KIND==='command') closeStackFloat();
    else if(!FLOAT_MODE){ state.cmd = !state.cmd; render(); }
    return;
  }
  if(FLOAT_MODE && (e.ctrlKey||e.metaKey) && ['n','r'].indexOf(e.key.toLowerCase())>=0) return;
  if((e.ctrlKey||e.metaKey) && !typing){
    var k = e.key.toLowerCase();
    if(k==='n'){ e.preventDefault(); state.modal={type:'newAccount',prov:'Muse',login:'web'}; render(); return; }
    if(k==='t'){ e.preventDefault();
      state.panel='todo'; state.panelTab='todo'; state.drawer=false; state.todoShowTrash=false; render();
      var ti=spaceById('todo-input'); if(ti) ti.focus(); return; }
    if(k==='r'){ e.preventDefault(); adapterRefresh(); return; }
    if(/^[1-9]$/.test(k)){
      var fp = railFilters()[+k-1];
      if(fp){ e.preventDefault(); state.filter = fp.id; state.view = 'chats';
        state.panel = null; state.drawer = false; render(); }
      return;
    }
  }
  if((e.ctrlKey||e.metaKey) && (state.panel==='todo'||state.panel==='notes') && !e.isComposing){
    var kk = e.key.toLowerCase();
    var isUndo = kk==='z' && !e.shiftKey;
    var isRedo = kk==='y' || (kk==='z' && e.shiftKey);
    if(isUndo || isRedo){
      if(!(typing && !(e.target.id==='todo-input' && !e.target.value.trim()))){
        e.preventDefault();
        if(isUndo) undoData(); else redoData();
        return;
      }
    }
  }
  if(e.key==='Escape'){
    if(ctxMenuEl && ctxMenuEl.classList.contains('show')){ closeCtx(); }
    else if(state.modal){ state.modal=null; stopVoiceTimer(); render(); }
    else if(state.settings){ state.settings=false; render(); }
    else if(state.plus){ state.plus=false; render(); }
    else if(state.cmd && !FLOAT_MODE){ state.cmd=false; state.cmdQuery=''; render(); }
    else if(FLOAT_MODE){ closeStackFloat(); }
    else if(state.panel){ if(state.panel==='dl') markDlAutoClosed(); state.panel=null; render(); }
    else if(state.drawer){ state.drawer=false; render(); }
    else if(state.stageOpen){ state.stageOpen=false; render(); }
  }
});

window.addEventListener('resize', function(){ positionSegThumbs(); repositionPills(); });

/* ---------------- dropdown popup (glass menu) ----------------
   The menu lives on <body> as position:fixed so grouped-list
   overflow:hidden never clips it; it anchors to its button and
   flips upward when there is no room below. */
var ddMenuEl = null, ddAnchor = null, ddOptsCur = [], ddPick = null, ddHl = -1;
var ddSuppressAnchor = null, ddSuppressUntil = 0;
function closeDd(){
  if(ddAnchor){
    ddAnchor.classList.remove('open');
    ddAnchor.setAttribute('aria-expanded','false');
  }
  ddAnchor = null; ddPick = null; ddHl = -1;
  if(ddMenuEl) ddMenuEl.classList.remove('show');
}
function setDdHl(i){
  if(!ddMenuEl || !ddOptsCur.length) return;
  ddHl = Math.max(0, Math.min(ddOptsCur.length-1, i));
  for(var j=0;j<ddMenuEl.children.length;j++)
    ddMenuEl.children[j].classList.toggle('hl', j===ddHl);
  var opt = ddMenuEl.children[ddHl];
  if(!opt) return;
  var top = opt.offsetTop, bottom = top + opt.offsetHeight;
  if(top < ddMenuEl.scrollTop) ddMenuEl.scrollTop = top - 5;
  else if(bottom > ddMenuEl.scrollTop + ddMenuEl.clientHeight)
    ddMenuEl.scrollTop = bottom - ddMenuEl.clientHeight + 5;
}
function pickDd(i, viaKeyboard){
  var o = ddOptsCur[i], fn = ddPick, anchor = ddAnchor;
  if(!o || !fn) return;
  closeDd();
  if(viaKeyboard){ ddSuppressAnchor = anchor; ddSuppressUntil = Date.now() + 300; }
  fn(o[0], o[1]);
}
function openDd(anchor, opts, curVal, onPick){
  if(ddAnchor === anchor){ closeDd(); return; }
  if(anchor === ddSuppressAnchor && Date.now() < ddSuppressUntil) return;
  closeDd();
  if(!ddMenuEl){
    ddMenuEl = document.createElement('div');
    ddMenuEl.className = 'dd-menu';
    ddMenuEl.setAttribute('role','listbox');
    (spaceById('stackspace-root')||document.body).appendChild(ddMenuEl);
  }
  ddAnchor = anchor; ddOptsCur = opts; ddPick = onPick;
  var sel = 0;
  opts.forEach(function(o,i){ if(String(o[0])===String(curVal)) sel = i; });
  ddMenuEl.innerHTML = opts.map(function(o,i){
    return '<button type="button" class="dd-opt '+(i===sel?'on':'')+'" role="option"'+
      ' aria-selected="'+(i===sel)+'" data-dd-i="'+i+'">'+
      '<span class="dd-check">'+ICON.check+'</span><span>'+esc(o[1])+'</span></button>';
  }).join('');
  var appEl = spaceById('stackspace-app');
  ddMenuEl.classList.toggle('dark',
    !!appEl && appEl.getAttribute('data-theme')==='dark');
  ddMenuEl.querySelectorAll('.dd-opt').forEach(function(el){
    var i = +el.getAttribute('data-dd-i');
    el.addEventListener('click', function(){ pickDd(i, false); });
    el.addEventListener('mouseenter', function(){ setDdHl(i); });
  });
  var rect = anchor.getBoundingClientRect();
  var wide = rect.width > 260;
  var width = Math.min(wide ? rect.width : Math.max(rect.width, 216),
    window.innerWidth - 16);
  ddMenuEl.style.width = width + 'px';
  ddMenuEl.style.visibility = 'hidden';
  ddMenuEl.classList.add('show');
  var h = ddMenuEl.offsetHeight;
  var below = rect.bottom + 6 + h <= window.innerHeight - 8;
  var left = wide ? rect.left : rect.right - width;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  ddMenuEl.style.left = left + 'px';
  ddMenuEl.style.top = (below ? rect.bottom + 6 : Math.max(8, rect.top - 6 - h)) + 'px';
  ddMenuEl.style.transformOrigin =
    (below ? 'top ' : 'bottom ') + (wide ? 'left' : 'right');
  ddMenuEl.style.visibility = '';
  anchor.classList.add('open');
  anchor.setAttribute('aria-expanded','true');
  setDdHl(sel);
  var selEl = ddMenuEl.children[sel];
  if(selEl) ddMenuEl.scrollTop =
    Math.max(0, selEl.offsetTop - (ddMenuEl.clientHeight - selEl.offsetHeight)/2);
}
document.addEventListener('pointerdown', function(e){
  if(!ddAnchor) return;
  if(ddMenuEl && ddMenuEl.contains(e.target)) return;
  if(ddAnchor.contains(e.target)) return;
  closeDd();
}, true);
document.addEventListener('scroll', function(e){
  if(ddAnchor && e.target !== ddMenuEl) closeDd();
}, true);
window.addEventListener('resize', closeDd);
document.addEventListener('keydown', function(e){
  if(!ddAnchor) return;
  if(e.key==='Escape' || e.key==='Tab'){
    e.preventDefault(); e.stopPropagation(); closeDd();
  } else if(e.key==='ArrowDown'){
    e.preventDefault(); e.stopPropagation(); setDdHl(ddHl+1);
  } else if(e.key==='ArrowUp'){
    e.preventDefault(); e.stopPropagation(); setDdHl(ddHl-1);
  } else if(e.key==='Home'){
    e.preventDefault(); e.stopPropagation(); setDdHl(0);
  } else if(e.key==='End'){
    e.preventDefault(); e.stopPropagation(); setDdHl(ddOptsCur.length-1);
  } else if(e.key==='Enter' || e.key===' '){
    e.preventDefault(); e.stopPropagation(); pickDd(ddHl, true);
  }
}, true);

/* slim floating scrollbar thumb: native bars are hidden in CSS,
   this shows only while the user is actually scrolling */
(function(){
  var thumb = document.createElement('div');
  thumb.className = 'scroll-thumb';
  thumb.setAttribute('aria-hidden','true');
  (spaceById('stackspace-root')||document.body).appendChild(thumb);
  var hideTimer = null, thumbRaf = 0, thumbEl = null, thumbH = 0;
  /* 滚轮帧率采样诊断（代理池/通讯录卡深查）：page-scroll 滚动期间
     采 rAF 帧间隔，停滚后落一条日志（帧数/最大帧/慢帧数/期间
     render 次数），下次看日志定性是绘制卡还是重渲染卡。20 秒节流。 */
  var jank = null, jankLogAt = 0;
  function jankSample(el){
    var now = performance.now();
    if(!jank){
      jank = {el:el, frames:0, slow:0, max:0, last:now, lastScroll:now,
        renders:(window.__stackRenderCount||0)};
      var step = function(t){
        if(!jank) return;
        var d = t - jank.last; jank.last = t;
        if(d > 0 && d < 1000){
          jank.frames++;
          if(d > jank.max) jank.max = d;
          if(d > 34) jank.slow++;
        }
        if(t - jank.lastScroll < 320){ requestAnimationFrame(step); return; }
        var j = jank; jank = null;
        if(IS_TAURI && j.frames >= 12 && Date.now() - jankLogAt >= 20000){
          jankLogAt = Date.now();
          invoke('record_client_diagnostic_log', {level:'info', category:'scroll',
            message:'scroll perf frames='+j.frames+' maxFrameMs='+Math.round(j.max)+
              ' slowFrames='+j.slow+' renders='+((window.__stackRenderCount||0)-j.renders)+
              ' rows='+(j.el.querySelectorAll('.node-row,.contact-row').length)+
              ' mainRenders='+((window.__stackMainRenderCount||0))+
              ' broadcasts='+((window.__stackSnapshotCount||0))
          }).catch(function(){});
        }
      };
      requestAnimationFrame(step);
    }
    jank.lastScroll = now;
  }
  /* 滚轮手动接管（全部滚动区，不只整页）：帧率正常却滚不动/
     动一点停。两个嫌疑一起治：
     1) 高精度滚轮/触控板发小额小数 deltaY（如每事件 <1px），
        scrollTop 写入被取整吞掉、余量不累积 → 动一点就停。
        这里按容器累积小数余量，攒满 1px 才写。
     2) 嵌套判定只看类名会误判：类在但实际不可滚（如设置
        modal-body overflow:hidden）时旧逻辑直接放弃、整页也不滚；
        嵌套区滚到边也不链式传给外层。现在逐层找「真可滚且
        该方向还有余量」的容器，滚到边按 overscroll-behavior
        决定是否链到外层。
     Ctrl 缩放与输入控件（textarea/select 等）不接管。
     附 wheel 诊断日志：聚合一轮滚动的事件数/deltaY 合计/
     deltaMode/target/实际写入/scrollTop 前后，下次看日志定性。 */
  var WHEEL_SEL = '.page-scroll,.list-scroll,.todo-list,.dl-list,.log-list,'+
    '.set-pane,.set-cats,.modal-body,.modal,.drawer-body,.cmd-list,'+
    '.imp-list,.chat-scroll,.diag-pre,.note-md,.rail-nav';
  var wheelRem = (typeof WeakMap!=='undefined') ? new WeakMap() : null;
  var wheelDiag = null, wheelDiagTimer = null, wheelDiagLogAt = 0;
  function wheelTargetDesc(t){
    if(!t || !t.tagName) return '?';
    var cls = (typeof t.className==='string' ? t.className : '')
      .split(/\s+/).filter(Boolean).slice(0,2).join('.');
    return t.tagName.toLowerCase()+(cls ? '.'+cls : '');
  }
  function wheelDiagNote(e, reason, appliedY, el, topBefore){
    if(!IS_TAURI) return;
    var now = Date.now();
    if(!wheelDiag) wheelDiag = {n:0, sumDy:0, sumDx:0, mode:e.deltaMode,
      target:wheelTargetDesc(e.target), applied:0, reason:reason,
      el:wheelTargetDesc(el), top0:topBefore, top1:topBefore};
    wheelDiag.n++;
    wheelDiag.sumDy += e.deltaY; wheelDiag.sumDx += e.deltaX;
    wheelDiag.mode = e.deltaMode;
    wheelDiag.applied += appliedY;
    wheelDiag.reason = reason;
    if(el){ wheelDiag.el = wheelTargetDesc(el); wheelDiag.top1 = el.scrollTop; }
    clearTimeout(wheelDiagTimer);
    wheelDiagTimer = setTimeout(function(){
      var d = wheelDiag; wheelDiag = null;
      if(!d || now - wheelDiagLogAt < 3000) return;
      wheelDiagLogAt = Date.now();
      invoke('record_client_diagnostic_log', {level:'info', category:'scroll',
        message:'wheel events='+d.n+' sumDy='+Math.round(d.sumDy*10)/10+
          ' sumDx='+Math.round(d.sumDx*10)/10+' mode='+d.mode+
          ' target='+d.target+' el='+d.el+' applied='+d.applied+
          ' top='+Math.round(d.top0)+'->'+Math.round(d.top1)+
          ' reason='+d.reason
      }).catch(function(){});
    }, 700);
  }
  /* 真可滚轴：overflow 允许滚且内容确实溢出（不看是否已到边）。
     contain 拦截只认这个——.modal 等容器挂了 overscroll contain
     但 overflow:hidden 根本不可滚，旧逻辑把它们当「到边的嵌套
     容器」拦下，滚轮永远链不到外层整页（日志 nested-contain-edge
     applied=0 top 不变）。不可滚的直接跳过链外层。 */
  function wheelAxis(el){
    var cs = getComputedStyle(el);
    var oy = cs.overflowY, ox = cs.overflowX;
    return {
      canY: (oy==='auto'||oy==='scroll'||oy==='overlay') &&
        el.scrollHeight > el.clientHeight + 1,
      canX: (ox==='auto'||ox==='scroll'||ox==='overlay') &&
        el.scrollWidth > el.clientWidth + 1,
      containY: cs.overscrollBehaviorY==='contain' ||
        cs.overscrollBehavior==='contain',
      containX: cs.overscrollBehaviorX==='contain' ||
        cs.overscrollBehavior==='contain'
    };
  }
  function wheelScrollable(el, dy, dx){
    if(!el) return false;
    var axis = wheelAxis(el);
    var canY = axis.canY, canX = axis.canX;
    if(dy && canY){
      var maxY = el.scrollHeight - el.clientHeight;
      if((dy>0 && el.scrollTop < maxY-0.5) || (dy<0 && el.scrollTop > 0.5)) return true;
    }
    if(dx && canX){
      var maxX = el.scrollWidth - el.clientWidth;
      if((dx>0 && el.scrollLeft < maxX-0.5) || (dx<0 && el.scrollLeft > 0.5)) return true;
    }
    return false;
  }
  document.addEventListener('wheel', function(e){
    if(e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if(!t || !t.closest) return;
    if(t.closest('input,textarea,select,[contenteditable="true"]')){
      wheelDiagNote(e, 'form-control', 0, null, 0); return;
    }
    var dy = e.deltaY, dx = e.deltaX;
    if(e.deltaMode === 1){ dy *= 33; dx *= 33; }
    else if(e.deltaMode === 2){
      dy *= (window.innerHeight||600); dx *= (window.innerWidth||800);
    }
    if(!dy && !dx){ wheelDiagNote(e, 'zero-delta', 0, null, 0); return; }
    /* 逐层找真可滚容器：类名命中但不可滚的跳过链外层（哪怕它
       挂了 overscroll contain）；只有真可滚且该轴 contain 的容器
       到边才不链外层（与原生行为一致）。 */
    var el = t.closest(WHEEL_SEL), hops = 0;
    while(el && hops++ < 6){
      if(wheelScrollable(el, dy, dx)) break;
      var axis = wheelAxis(el);
      if((dy && axis.canY && axis.containY) ||
         (dx && axis.canX && axis.containX)){
        wheelDiagNote(e, 'nested-contain-edge maxY='+
          Math.round(el.scrollHeight - el.clientHeight)+
          ' maxX='+Math.round(el.scrollWidth - el.clientWidth),
          0, el, el.scrollTop); return;
      }
      el = el.parentElement ? el.parentElement.closest(WHEEL_SEL) : null;
    }
    if(!el){ wheelDiagNote(e, 'no-scrollable', 0, null, 0); return; }
    e.preventDefault();
    var topBefore = el.scrollTop;
    /* 小数余量累积：方向变了或停顿久了清余量，防反向窜动。 */
    var rem = wheelRem ? (wheelRem.get(el) || {x:0, y:0, at:0}) : {x:0, y:0, at:0};
    var now = Date.now();
    if(now - rem.at > 400){ rem.x = 0; rem.y = 0; }
    if((dy>0) !== (rem.y>0) && rem.y) rem.y = 0;
    if((dx>0) !== (rem.x>0) && rem.x) rem.x = 0;
    var totalY = rem.y + dy, totalX = rem.x + dx;
    var appliedY = Math.trunc(totalY), appliedX = Math.trunc(totalX);
    rem.y = totalY - appliedY; rem.x = totalX - appliedX; rem.at = now;
    if(wheelRem) wheelRem.set(el, rem);
    if(appliedY) el.scrollTop += appliedY;
    if(appliedX) el.scrollLeft += appliedX;
    wheelDiagNote(e, appliedY||appliedX ? 'applied' : 'accumulating',
      appliedY, el, topBefore);
  }, {capture:true, passive:false});
  document.addEventListener('scroll', function(e){
    var el = e.target;
    if(!el || el===document || !el.getBoundingClientRect) return;
    if(el.classList && el.classList.contains('page-scroll')) jankSample(el);
    if(Date.now() < suppressScrollThumbUntil) return;
    /* 滚轮事件可一帧连发多次：只记最新容器，rAF 里每帧最多
       读一次布局（scrollHeight/getBoundingClientRect）写一次
       thumb 位置，避免长列表页滚动时反复强制 reflow。 */
    thumbEl = el;
    if(thumbRaf) return;
    thumbRaf = requestAnimationFrame(function(){
      thumbRaf = 0;
      var el = thumbEl; thumbEl = null;
      if(!el || !el.isConnected) return;
      var range = el.scrollHeight - el.clientHeight;
      if(range <= 0) return;
      var rect = el.getBoundingClientRect();
      if(rect.height <= 0 || rect.width <= 0) return;
      var h = Math.max(30, rect.height * el.clientHeight / el.scrollHeight);
      if(Math.abs(h - thumbH) > 1){ thumbH = h; thumb.style.height = h + 'px'; }
      var y = rect.top + (el.scrollTop / range) * (rect.height - thumbH);
      thumb.style.transform = 'translate3d(' + (rect.right - 7) + 'px,' + y + 'px,0)';
      thumb.classList.add('show');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function(){ thumb.classList.remove('show'); }, 850);
    });
  }, {capture:true, passive:true});
})();

/* ---------------- resizable list column, per-panel memory ----------------
   Drag the right edge of the session-list / left-panel column to
   stretch it rightwards; the chat stage narrows to compensate.
   Each panel (session list / downloads / todo / notes / account
   detail) remembers its own width in state.panelWs: dragging
   updates the showing panel's memory, and render() slides the
   column to the newly opened panel's remembered width, so a wide
   todo panel never makes the session list wide (or vice versa).
   Memories are saved (width preferences only) so reopening the
   page keeps them; the old single-width save migrates to the
   session list. Double-click the edge resets the current panel
   to its default (Home/End / arrow keys nudge it when focused).
   Bounds: 220px min, and never so wide that the stage is squeezed
   under ~340px — that clamp only limits the applied width, the
   remembered width itself is kept for a wider window. */
var LIST_W_MIN = 220, LIST_W_MAX = 600;
var PANEL_W_DEFAULTS = {list:268, dl:322, todo:368, notes:368, detail:304, logs:420};
var PANEL_W_NAMES = {list:'会话列表', dl:'下载', todo:'待办', notes:'笔记', detail:'账号详情', logs:'日志'};
try{
  var savedPanelWs = JSON.parse(localStorage.getItem('stack-panel-ws') || 'null');
  if(savedPanelWs){
    Object.keys(PANEL_W_DEFAULTS).forEach(function(k){
      var w = parseInt(savedPanelWs[k], 10);
      if(w>=LIST_W_MIN && w<=LIST_W_MAX) state.panelWs[k] = w;
    });
  } else {
    var savedListW = parseInt(localStorage.getItem('stack-list-w'), 10);
    if(savedListW>=LIST_W_MIN && savedListW<=LIST_W_MAX) state.panelWs.list = savedListW;
  }
}catch(e){}
state.listW = state.panelWs.list;
function colKind(){ return leftPanelKind() || 'list'; }
function rememberedListW(kind){
  var w = state.panelWs[kind];
  return (typeof w==='number' && isFinite(w)) ? w : PANEL_W_DEFAULTS[kind];
}
function savePanelWs(){
  try{
    localStorage.setItem('stack-panel-ws', JSON.stringify(state.panelWs));
    localStorage.setItem('stack-list-w', state.panelWs.list);
  }catch(e){}
}
/* applied width for the showing panel: its memory, window-clamped */
function syncListW(){
  state.listW = clampListW(rememberedListW(colKind()));
  return state.listW;
}
function resizerHtml(){
  return '<div class="col-resizer" id="col-resizer" role="separator" aria-orientation="vertical"'+
    ' aria-label="拖拽调整'+PANEL_W_NAMES[colKind()]+'宽度（单独记忆）"'+
    ' aria-valuemin="'+LIST_W_MIN+'" aria-valuemax="'+LIST_W_MAX+'"'+
    ' aria-valuenow="'+state.listW+'" tabindex="0"'+
    ' title="拖拽调整宽度 · 每个面板单独记忆 · 双击恢复默认"></div>';
}
function clampListW(w){
  var max = LIST_W_MAX;
  var cols = spaceQuery('.cols');
  if(cols) max = Math.min(max, cols.clientWidth - 78 - 340); /* rail + min stage */
  if(max < LIST_W_MIN) max = LIST_W_MIN;
  return Math.round(Math.max(LIST_W_MIN, Math.min(max, w)));
}
function applyListW(){
  var app = spaceById('stackspace-app');
  if(app) app.style.setProperty('--list-w', state.listW+'px');
  var r = spaceById('col-resizer');
  if(r) r.setAttribute('aria-valuenow', state.listW);
}
function setListW(w){
  state.listW = clampListW(w);
  state.panelWs[colKind()] = state.listW; /* only this panel's memory moves */
  applyListW(); /* live during drag: no re-render, stage just narrows */
  savePanelWs();
  adapterGeometryBurst(60); /* 真 WebView 跟随舞台新位置/宽度 */
}
var colDrag = null;
function onResizer(e){
  return !!(e.target && e.target.closest && e.target.closest('#col-resizer'));
}
document.addEventListener('pointerdown', function(e){
  if(!onResizer(e) || window.innerWidth<=820) return;
  e.preventDefault();
  colDrag = {x:e.clientX, w:state.listW};
  var rootEl = document.getElementById('stackspace-root');
  if(rootEl) rootEl.classList.add('col-dragging');
  var app = spaceById('stackspace-app');
  if(app) app.classList.add('col-dragging');
  var r = spaceById('col-resizer');
  if(r) r.classList.add('dragging');
});
document.addEventListener('pointermove', function(e){
  if(!colDrag) return;
  /* 真机 uiZoom 是 WebView 原生缩放，clientX 已是 CSS px，不再除缩放 */
  setListW(colDrag.w + (e.clientX - colDrag.x));
});
function endColDrag(){
  if(!colDrag) return;
  colDrag = null;
  var rootEl = document.getElementById('stackspace-root');
  if(rootEl) rootEl.classList.remove('col-dragging');
  var app = spaceById('stackspace-app');
  if(app) app.classList.remove('col-dragging');
  var r = spaceById('col-resizer');
  adapterGeometryBurst(80);
  if(r) r.classList.remove('dragging');
}
document.addEventListener('pointerup', endColDrag);
document.addEventListener('pointercancel', endColDrag);
document.addEventListener('dblclick', function(e){
  if(onResizer(e)) setListW(PANEL_W_DEFAULTS[colKind()]);
});
document.addEventListener('keydown', function(e){
  if(!e.target || e.target.id!=='col-resizer') return;
  var step = e.shiftKey ? 24 : 8;
  if(e.key==='ArrowRight'){ e.preventDefault(); setListW(state.listW+step); }
  else if(e.key==='ArrowLeft'){ e.preventDefault(); setListW(state.listW-step); }
  else if(e.key==='Home'){ e.preventDefault(); setListW(LIST_W_MIN); }
  else if(e.key==='End'){ e.preventDefault(); setListW(LIST_W_MAX); }
});

initAdapter();

/* ================================================================
   适配层（空间 → 真后端）：snapshot 组装空间数据模型，动作接真命令。
   后端接口不动；对不上项见 stack-compare/空间对不上清单.md。
   ================================================================ */
var IS_PREVIEW = !('__TAURI_INTERNALS__' in window);
var SNAP = null;
var lastPageSnapSig = null; /* 整页广播去重签名，见 applySnapshot 尾 */
var todoBookCurrent = 'global-todo', noteBookCurrent = 'global-note';
var todoOpenAttemptedFor = {}; /* 跟随会话的待办本缺本时只自动建一次 */
var noteOpenAttemptedFor = {}; /* 跟随会话的笔记本缺本时只自动建一次 */
var latencyCache = {};
var customSoundDataUrl = null, customSoundDirty = false;
var appVersion = '';
var lastActiveAt = {}; /* space id -> ts, 在线栈序 */
var idleSince = Date.now(), lastSwitchAt = 0;
var syncDiffTimer = null, syncDiffRunning = false, syncDiffQueued = false;
var prevTodoSnap = null; /* 上次 snapshot 的待办/笔记镜像，diff 基准 */

/* 左栏宽度变化（拉伸拖动/面板记忆跳宽滑动）时舞台位置连续移动：
   在动画窗口内逐帧把 .stage 实测几何同步给后端，真 WebView 跟随，
   不被左栏盖住也不挤进假舞台。main.ts 按 .stage rect 计算。 */
var geometryBurstUntil = 0, geometryBurstRaf = null, geometryBurstTimer = null;
function adapterGeometryBurst(ms){
  if(FLOAT_MODE) return;
  geometryBurstUntil = Math.max(geometryBurstUntil, Date.now() + (ms||120));
  /* rAF 在窗口被遮挡时暂停：setTimeout 兜底在动画结束后补发最终几何，
     否则真 WebView 停在滑动中间值盖住左栏面板 */
  clearTimeout(geometryBurstTimer);
  geometryBurstTimer = setTimeout(function(){
    var b = bridge();
    if(b) b.syncGeometry();
  }, (ms||120) + 60);
  if(geometryBurstRaf) return;
  var step = function(){
    geometryBurstRaf = null;
    var b = bridge();
    if(b) b.syncGeometry();
    if(Date.now() < geometryBurstUntil)
      geometryBurstRaf = requestAnimationFrame(step);
  };
  geometryBurstRaf = requestAnimationFrame(step);
}
function spaceById(id){
  var root = document.getElementById('stackspace-root');
  if(root){ var el = root.querySelector('#'+(window.CSS&&CSS.escape?CSS.escape(id):id)); if(el) return el; }
  return document.getElementById(id);
}
function spaceQuery(sel){ var r=document.getElementById('stackspace-root'); return r?r.querySelector(sel):document.querySelector(sel); }
function spaceQueryAll(sel){ var r=document.getElementById('stackspace-root'); return r?r.querySelectorAll(sel):document.querySelectorAll(sel); }
function avatarInner(a){
  return a.avatarUrl ? '<img class="'+(a.avatarCustom?'avatar-custom':'avatar-photo')
    +'" src="'+esc(a.avatarUrl)+'" alt="" draggable="false">'
    : esc(a.letter);
}
function provColor(prov){
  return {group:'#e9e9ee',Muse:'#016ae5',
    gpt:'#111111',gemini:'linear-gradient(135deg,#4285f4,#9b72cb)',
    ds:'#4d6bfe',doubao:'#3370ff',
    ext:'#6366f1'}[prov] || '#64748b';
}
function parseSpaceId(id){
  if(!id) return null;
  if(id.indexOf('group:')===0) return {kind:'group', groupId:id.slice(6)};
  if(id.indexOf('ext:')===0){
    var rest = id.slice(4), i = rest.indexOf(':');
    return {kind:'external', providerId:rest.slice(0,i), uuid:rest.slice(i+1)};
  }
  if(id.indexOf('acc:')===0){
    var r2 = id.slice(4), j = r2.indexOf(':');
    return {kind:'account', providerId:r2.slice(0,j), uuid:r2.slice(j+1)};
  }
  return null;
}
function fmtBytes(n){
  if(!n) return '—';
  if(n>=1048576) return (n/1048576).toFixed(1)+' MB';
  if(n>=1024) return Math.round(n/1024)+' KB';
  return n+' B';
}
function loadDownloads(){
  try{ return JSON.parse(localStorage.getItem('stackspace.downloads')||'[]'); }
  catch(e){ return []; }
}
function saveDownloads(){
  try{ localStorage.setItem('stackspace.downloads', JSON.stringify(DOWNLOADS.slice(0,50))); }
  catch(e){}
}
/* 左栏自定义平台 + 内置平台显示名/图标字/颜色覆盖：本地持久化。
   自定义平台带 providerId 时是真后端平台（add_custom_provider），
   其账号 prov 映射到该左栏条目；无 providerId 的仅左栏条目。 */
function loadCustomPlatforms(){
  try{ return JSON.parse(localStorage.getItem('stack.customPlatforms')||'[]'); }
  catch(e){ return []; }
}
function saveCustomPlatforms(){
  try{
    localStorage.setItem('stack.customPlatforms', JSON.stringify(
      PROVIDERS.filter(function(p){ return p.custom; }).map(function(p){
        return {id:p.id, label:p.label, letter:p.letter, color:p.color,
          url:p.url||'', providerId:p.providerId||null};
      })));
  }catch(e){}
}
function loadPlatformOverrides(){
  try{ return JSON.parse(localStorage.getItem('stack.platformOverrides')||'{}'); }
  catch(e){ return {}; }
}
function savePlatformOverrides(){
  var map = loadPlatformOverrides();
  PROVIDERS.forEach(function(p){
    if(p.custom || p.id==='all') return;
    map[p.id] = {label:p.label, letter:p.letter, color:p.color};
  });
  try{ localStorage.setItem('stack.platformOverrides', JSON.stringify(map)); }
  catch(e){}
}
function applyPlatformPrefs(){
  var ov = loadPlatformOverrides();
  PROVIDERS.forEach(function(p){
    var o = ov[p.id];
    if(o && !p.custom){
      if(o.label) p.label = o.label;
      if(o.letter) p.letter = o.letter;
      if(o.color && !p.icon) p.color = o.color;
    }
  });
  loadCustomPlatforms().forEach(function(cp){
    if(!cp || !cp.id || PROVIDERS.some(function(p){ return p.id===cp.id; })) return;
    PROVIDERS.push({id:cp.id, label:cp.label||'自定义平台',
      letter:cp.letter||'自', color:cp.color||'#64748b',
      url:cp.url||'', custom:true, providerId:cp.providerId||null});
  });
}
function customPlatformForProvider(providerId){
  return PROVIDERS.filter(function(p){
    return p.custom && p.providerId && p.providerId===providerId; })[0] || null;
}
function adapterCreatePlatform(name, url, letter, color){
  function addEntry(providerId){
    var p = {id:uid('cp'), label:name, letter:letter, color:color,
      url:url, custom:true, providerId:providerId||null};
    PROVIDERS.push(p);
    saveCustomPlatforms();
    state.modal = null;
    showPlatform(p.id);
  }
  if(!url){ addEntry(null); return; }
  var host = '';
  try{ host = new URL(url).hostname; }catch(e){}
  if(!host){ toast('站点地址需为完整网址，如 https://example.com/chat'); return; }
  invoke('add_custom_provider', {
    name:name, shortName:name.slice(0,8),
    entryUrl:url, allowedHosts:[host]
  }).then(function(snap){
    var provs = snap.providers || [];
    var created = provs.filter(function(x){
      return x.name===name || (x.entryUrl && x.entryUrl===url); }).pop()
      || provs[provs.length-1];
    addEntry(created ? created.id : null);
    applySnapshot(snap, true);
  }).catch(function(e){ toast('添加平台失败：'+e); });
}
function adapterSavePlatformEdit(m, name){
  var p = prov(m.id);
  var urlEl = document.getElementById('plat-edit-url');
  if(p.custom && urlEl && urlEl.value.trim() !== (p.url||'') && p.providerId){
    toast('已保存显示名；站点地址后端暂不支持修改，账号仍走原地址');
  } else if(p.custom && urlEl){
    p.url = urlEl.value.trim();
  }
  p.label = name;
  if(!p.icon && p.id!=='group'){
    var letterEl = document.getElementById('plat-edit-letter');
    var letter = letterEl ? letterEl.value.trim() : '';
    if(letter) p.letter = letter.slice(0,2);
    if(m.color) p.color = m.color;
  }
  if(p.custom) saveCustomPlatforms(); else savePlatformOverrides();
  var wasShown = railShown(p.id);
  setRailPlatform(p.id, !!m.visible);
  if(m.visible && !wasShown) markJustAdded(p.id);
  state.modal = null;
  render();
  toast(m.visible ? '已保存「'+name+'」' : '已保存，「'+name+'」已从左栏隐藏');
}
function loadLocalSettings(){
  try{ return JSON.parse(localStorage.getItem('stackspace.localSettings')||'{}'); }
  catch(e){ return {}; }
}
function saveLocalSettings(){
  var keep = {};
  ['autoRefresh','fontSize','siteAdapt']
    .forEach(function(k){ keep[k] = SETTINGS[k]; });
  try{ localStorage.setItem('stackspace.localSettings', JSON.stringify(keep)); }catch(e){}
}
function appearance(){
  try{ return JSON.parse(localStorage.getItem('maam_appearance_v1')||'{}'); }
  catch(e){ return {}; }
}
function saveAppearance(){
  var a = appearance();
  a.density = SETTINGS.density==='compact' ? 'compact' : 'comfortable';
  a.glassBlurPx = SETTINGS.glassBlur;
  a.reduceMotion = !!SETTINGS.reduceMotion;
  a.performanceMode = !!SETTINGS.perfMode;
  try{ localStorage.setItem('maam_appearance_v1', JSON.stringify(a)); }catch(e){}
}

function settingsFromSnapshot(snap){
  var st = snap.settings || {}, ap = appearance(), local = loadLocalSettings();
  var lang = 'zh';
  try{ if((localStorage.getItem('maam_language')||'').indexOf('en')===0) lang='en'; }catch(e){}
  var sort = 'recent';
  try{ sort = localStorage.getItem('maam.desktop.chatSortMode')==='manual' ? 'manual' : 'recent'; }catch(e){}
  function langIn(v){ return v==='zh-CN' ? 'zh' : (v||'zh'); }
  return {
    density: ap.density==='compact' ? 'compact' : 'cozy',
    fontSize: local.fontSize || 'normal',
    reduceMotion: !!ap.reduceMotion,
    notify: st.replyNotificationEnabled !== false,
    notifySound: !!st.replySoundEnabled,
    desktopNotify: st.replyNotificationEnabled !== false,
    dnd: false, groupNotify: 'all', badge: true,
    autoRefresh: local.autoRefresh !== false,
    sort: sort,
    language: lang,
    relayEnable: !!(st.relayProxy && st.relayProxy.enabled),
    relayUrl: (st.relayProxy && st.relayProxy.manualUrl) || '',
    relayToken: '',
    browserBridge: !!(st.browserBridge && st.browserBridge.enabled),
    bridgePort: String((st.browserBridge && st.browserBridge.port) || 17865),
    computerControl: !!(st.computerUse && st.computerUse.enabled),
    computerApprove: !st.computerUse || st.computerUse.approvalMode==='always_ask',
    siteAdapt: local.siteAdapt !== false,
    translationEngine: st.translationEngine || 'free',
    translationLang: langIn(st.translationTargetLang),
    translationSecondary: langIn(st.translationSecondaryLang || 'en'),
    tray: st.minimizeToTray === true,
    preventSleep: !!st.preventSleep,
    downloadDir: st.downloadDirectory || '',
    globalShortcut: st.globalShortcut || '',
    uiZoom: st.uiZoomPercent || 100,
    glassBlur: typeof ap.glassBlurPx==='number' ? ap.glassBlurPx : 28,
    perfMode: !!ap.performanceMode,
    autoApprove: !!st.autoApprove,
    syncIntervalMin: typeof st.silentSyncIntervalMins==='number' ? st.silentSyncIntervalMins : 15,
    replyNotify: st.replyNotificationEnabled !== false,
    replySound: !!st.replySoundEnabled,
    soundVolume: typeof st.replySoundVolume==='number' ? st.replySoundVolume : 85,
    soundPreset: ['crystal','pop','marimba','piano'].indexOf(st.replySoundPreset)>=0 ? st.replySoundPreset : 'crystal',
    customSound: st.replySoundCustomName || '',
    notifyBgOnly: st.notifyOnlyWhenBackground !== false,
    feishuNotify: !!st.feishuNotifyEnabled,
    feishuWebhook: st.feishuWebhook || '',
    hubUrl: st.resourceHubUrl || '',
    hubToken: st.resourceHubToken || '',
    diagSummary: SETTINGS.diagSummary || '',
    railPlatforms:(function(){
      var map = {group:railVis('group'), Muse:railVis('Muse'),
        gpt:railVis('gpt'), gemini:railVis('gemini'), ds:railVis('ds'),
        doubao:railVis('doubao'), ext:railVis('ext')};
      PROVIDERS.forEach(function(p){
        if(p.custom) map[p.id] = railVis(p.id);
      });
      return map;
    })()
  };
}

function applySnapshot(snap, forceRender){
  if(!snap) return;
  if(SNAP && typeof snap.stateVersion==='number' &&
     typeof SNAP.stateVersion==='number' && snap.stateVersion < SNAP.stateVersion) return;
  /* 笔记编辑中：保住正在打的字，snapshot 回声不覆盖 */
  var editingNote = null;
  if((state.panel==='todo' || state.panel==='notes') && state.noteId){
    var nt = document.getElementById('note-title'), nb = document.getElementById('note-body');
    if(nt || nb) editingNote = {id:state.noteId,
      title: nt ? nt.value : null, body: nb ? nb.value : null};
  }
  SNAP = snap;
  var pinned = pinnedIds(), unread = unreadMap(), touch = lastTouchMap();
  var providerName = {};
  (snap.providers||[]).forEach(function(p){ providerName[p.id] = p.name; });
  var warm = {}, generating = {}, working = {};
  (snap.warmAccounts||[]).forEach(function(k){ warm[k.providerId+':'+k.uuid] = 1; });
  (snap.generatingAccounts||[]).forEach(function(k){ generating[k.providerId+':'+k.uuid] = 1; });
  (snap.workingAccounts||[]).forEach(function(k){ working[k.providerId+':'+k.uuid] = 1; });
  var statusTexts = snap.statusTexts || {};

  /* ---- 代理池 → NODES/SUBS ---- */
  NODES = []; SUBS = [];
  (snap.proxyPools||[]).forEach(function(pool){
    var subNodes = pool.subscriptionNodes || [];
    if(pool.subscriptionUrl || subNodes.length){
      SUBS.push({id:pool.id, name:pool.name, url:pool.subscriptionUrl||'（粘贴导入）',
        updated: pool.subscriptionUpdatedAtMs ? fmtDateTime(pool.subscriptionUpdatedAtMs) : '未更新',
        variant:0, autoSelect:!!pool.autoBest});
    }
    subNodes.forEach(function(n){
      var id = pool.id+':'+n.id;
      var region = guessRegion(n.name);
      var subProto = PROTO_LABEL[(n.protocol||'').toLowerCase()] || (n.protocol||'').toUpperCase();
      var subExit = isLocalHost(n.server) ? cachedExit(subProto, n.server, n.port) : null;
      NODES.push({id:id, name:n.name, region:region || (n.protocol||'').slice(0,2).toUpperCase(),
        proto:subProto,
        exitIp:subExit ? subExit.ip : '', exitRegion:subExit ? subExit.region : '',
        host:n.server, port:n.port, latency: latencyCache[id]!=null ? latencyCache[id] : null,
        state: latencyCache[id]!=null && latencyCache[id]>150 ? 'slow' : 'online',
        color:regionColor(region, n.name), source:pool.id,
        enabled:n.enabled!==false, link:'', poolId:pool.id, nodeId:n.id,
        tz:pool.timezone || REGION_TZ[region] || 'Asia/Shanghai', bypassTun:pool.bypassTun!==false});
    });
    (pool.proxies||[]).forEach(function(line, idx){
      var p = parseNodeLink(line);
      var id = pool.id+':manual:'+idx;
      var name = p ? p.name : line.slice(0,40);
      var region = guessRegion(name);
      var manExit = p && isLocalHost(p.host) ? cachedExit(p.proto, p.host, p.port) : null;
      NODES.push({id:id, name:name, region:region || '手',
        proto:p ? p.proto : '', host:p ? p.host : '', port:p ? p.port : 0,
        exitIp:manExit ? manExit.ip : '', exitRegion:manExit ? manExit.region : '',
        latency: latencyCache[id]!=null ? latencyCache[id] : null,
        state: latencyCache[id]!=null && latencyCache[id]>150 ? 'slow' : 'online',
        color:regionColor(region, name), source:'manual', enabled:true,
        link:line, user:p?p.user:'', pass:p?p.pass:'', poolId:pool.id, manualIdx:idx,
        tz:pool.timezone || REGION_TZ[region] || 'Asia/Shanghai', bypassTun:pool.bypassTun!==false});
    });
  });
  var manualPool = (snap.proxyPools||[]).filter(function(pl){ return !pl.subscriptionUrl; })[0]
    || (snap.proxyPools||[])[0] || null;
  MANUAL_POOL = {id:'manual', name:'手动节点池',
    autoSelect: manualPool ? !!manualPool.autoBest : false,
    realPoolId: manualPool ? manualPool.id : null};

  /* ---- 账号/群聊/外部 → ACCOUNTS/CHATS ---- */
  ACCOUNTS = []; CHATS = {};
  (snap.groupChats||[]).forEach(function(g){
    var id = 'group:'+g.id;
    var last = g.messages[g.messages.length-1];
    var ts = last ? last.createdAtMs : (touch[id] || g.createdAtMs);
    lastActiveAt[id] = ts || 0;
    ACCOUNTS.push({id:id, kind:'group', prov:'group', name:g.name,
      tag:'群('+(g.members.length)+')', tagCls:'group', color:provColor('group'),
      letter:'群', state:'online', warm:false, unread:unread[id]||0, pinned:pinned.has(id),
      time:fmtSessionTime(ts), email:'', proxy:'direct',
      members:g.members.map(function(m){ return 'acc:'+m.providerId+':'+m.uuid; }),
      kb:(g.sharedSkills||[]).map(function(sk){ return {id:sk.id, name:sk.name,
          size:Math.max(1,Math.round((sk.content||'').length/102.4)/10)+' KB',
          time:sk.description||'', on:sk.enabled!==false, content:sk.content||''}; })
        .concat(g.sharedContext ? [{id:'__ctx__', name:'共享上下文', size:Math.max(1,Math.round(g.sharedContext.length/102.4)/10)+' KB',
          time:'成员回复时引用', on:true, content:g.sharedContext}] : []),
      files:(g.messages||[]).reduce(function(arr,m){
          (m.media||[]).forEach(function(md, mi){
            arr.push({id:m.id+':'+mi, name:md.name||'附件',
              size:md.sizeBytes?fmtBytes(md.sizeBytes):'', time:fmtDateTime(m.createdAtMs),
              from:m.senderName||'我', localPath:md.localPath||'', url:md.url||''});
          }); return arr; }, []),
      preview:last ? ((last.senderName?last.senderName+': ':'')+last.content).slice(0,60)
                   : g.members.length+' 个成员',
      quota:null, avatarUrl:g.customAvatarUrl||null, avatarCustom:true, lastAct:ts||0});
    CHATS[id] = (g.messages||[]).map(function(m){
      return [m.role==='user'?'me':'ai', m.role==='user'?'':(m.senderName||''), m.content];
    });
  });
  (snap.accounts||[]).forEach(function(a){
    var cp = customPlatformForProvider(a.providerId);
    var prov = cp ? cp.id : provOf(a.providerId);
    var id = 'acc:'+a.providerId+':'+a.uuid;
    var key = a.providerId+':'+a.uuid;
    var isGen = !!generating[key], isWarm = !!warm[key], statusText = statusTexts[key] || '';
    var quota = typeof a.quotaPercent==='number'
      ? {pct:Math.max(0,Math.min(100,Math.round(a.quotaPercent))),
         text:a.quotaText || ('额度剩余 '+Math.round(a.quotaPercent)+'%')}
      : null;
    var loggedOut = a.authState==='logged_out';
    var ts = touch[id] || a.createdAtMs;
    lastActiveAt[id] = ts || 0;
    var proxy = 'direct';
    if(a.proxyPoolId && a.proxyPoolNodeId &&
       a.proxyPoolNodeId.indexOf('manual:')===0){
      var rawLine = a.proxyPoolNodeId.slice(7);
      var mn = NODES.filter(function(n){
        return n.poolId===a.proxyPoolId && n.source==='manual' && n.link===rawLine; })[0];
      proxy = mn ? mn.id : 'auto:'+a.proxyPoolId;
    }
    else if(a.proxyPoolId && a.proxyPoolNodeId) proxy = a.proxyPoolId+':'+a.proxyPoolNodeId;
    else if(a.proxyPoolId) proxy = 'auto:'+(MANUAL_POOL.realPoolId && a.proxyPoolId===MANUAL_POOL.realPoolId ? 'manual' : a.proxyPoolId);
    else if(a.proxyUrl) proxy = 'url:'+a.proxyUrl;
    var front = null;
    if(a.proxyViaRelay && a.proxyRelayUrl){
      var fp = parseNodeLink(a.proxyRelayUrl);
      front = fp ? {link:a.proxyRelayUrl, name:fp.name, proto:fp.proto, host:fp.host, port:fp.port}
                 : {link:a.proxyRelayUrl, name:'前置代理', proto:'', host:'', port:0};
    }
    ACCOUNTS.push({id:id, kind:'account', providerId:a.providerId, uuid:a.uuid,
      prov:prov, name:a.alias || providerName[a.providerId] || a.providerId,
      tag:(providerName[a.providerId]||a.providerId)+' · 网页',
      tagCls:loggedOut?'warn':'web', color:cp ? cp.color : provColor(prov),
      letter:(a.alias||'?').slice(0,1),
      state:loggedOut?'offline':(quota&&quota.pct<=15?'limited':'online'), warm:isWarm,
      unread:unread[id]||0, pinned:pinned.has(id), time:fmtSessionTime(ts),
      email:a.loginEmail||'', note:a.accountNote||'', proxy:proxy, frontProxy:front,
      proxySkipSystemProxy:!!a.proxySkipSystemProxy,
      tz:a.timezone||'Asia/Shanghai', quotaDetail:a.quotaDetail||null, lightweight:!!a.lightweightChat,
      preview:statusText || (isGen?'正在回复…':loggedOut?'登录态失效，请重登'
        :(quota&&quota.pct<=15?'额度剩余 '+quota.pct+'%'
        :(isWarm?'页面已打开':'点击打开会话'))),
      quota:quota, avatarUrl:a.customAvatarUrl||a.avatarUrl||null, avatarCustom:!!a.customAvatarUrl,
      cookieExpiresAtMs:a.cookieExpiresAtMs, lastAct:ts||0});
    CHATS[id] = IS_PREVIEW
      ? [['me','','预览假数据，刷新还原。真机这里是账号网页本身。'],
         ['ai','', loggedOut?'登录态已失效，重新登录后这里会恢复。':'页面已打开，占着内存；点「在线」能关。']]
      : [];
  });
  (snap.externalAgents||[]).forEach(function(ext){
    var pid = ext.kind==='openai_api' ? 'api' : 'cli';
    var id = 'ext:'+pid+':'+ext.id;
    var ts = touch['acc:'+pid+':'+ext.id] || 0;
    lastActiveAt[id] = ts;
    ACCOUNTS.push({id:id, kind:'external', providerId:pid, uuid:ext.id, prov:'ext',
      name:ext.name||ext.id, tag:pid==='api'?'API':'CLI', tagCls:'ext',
      color:provColor('ext'), letter:(ext.name||'A').slice(0,1), state:'online', warm:false,
      unread:unread['acc:'+pid+':'+ext.id]||0, pinned:pinned.has(id),
      time:fmtSessionTime(ts), email:ext.kind==='openai_api' ? (ext.baseUrl||'') : ((ext.command||'')+' '+(ext.args||[]).join(' ')).trim(),
      model:ext.model||'', extKind:ext.kind, proxy:'direct', tz:'Asia/Shanghai',
      preview:ext.model||'外部 Agent', quota:null, avatarUrl:null, lastAct:ts});
    CHATS[id] = IS_PREVIEW ? [['ai','',(ext.model||'外部 Agent')+' 已就绪（预览）。']] : [];
  });
  if(SETTINGS.sort==='recent'){
    ACCOUNTS.sort(function(x,y){ return (y.lastAct||0)-(x.lastAct||0); });
  }

  state.openIds = (snap.warmAccounts||[]).map(function(k){
    return 'acc:'+k.providerId+':'+k.uuid;
  }).filter(function(id){ return ACCOUNTS.some(function(a){ return a.id===id; }); });
  /* online slots: existing keep theirs (click/touch never reorders);
     newly warm join at the end in listed order; an unread increase
     (new message while not viewing) moves that session to the front.
     First snapshot: sessions already carrying unread start in front. */
  var firstOnlineSync = Object.keys(prevUnreadById).length===0;
  ACCOUNTS.forEach(function(a){
    var prev = prevUnreadById[a.id];
    if(state.openIds.indexOf(a.id)>=0){
      if(onlineSeqById[a.id]==null && a.unread>0 && (firstOnlineSync || (prev!=null && a.unread>prev)))
        moveOnlineToFront(a);
      else if(prev!=null && a.unread>prev && state.activeId!==a.id)
        moveOnlineToFront(a);
      else joinOnlineList(a);
    }
    a.onlineSeq = onlineSeqById[a.id]!=null ? onlineSeqById[a.id] : null;
    prevUnreadById[a.id] = a.unread;
  });
  state.generating = {};
  Object.keys(generating).forEach(function(k){ state.generating['acc:'+k] = true; });
  state.working = {};
  Object.keys(working).forEach(function(k){ state.working['acc:'+k] = true; });
  state.statusTexts = {};
  Object.keys(statusTexts).forEach(function(k){ state.statusTexts['acc:'+k] = statusTexts[k]; });
  if(snap.activeGroupId) state.activeId = 'group:'+snap.activeGroupId;
  else if(snap.activeAccount)
    state.activeId = 'acc:'+snap.activeAccount.providerId+':'+snap.activeAccount.uuid;
  else if(!ACCOUNTS.some(function(a){ return a.id===state.activeId; }))
    state.activeId = null;
  if(FLOAT_KIND==='drawer' && drawerTargetId &&
     ACCOUNTS.some(function(a){ return a.id===drawerTargetId; })){
    state.activeId = drawerTargetId;
  }

  /* ---- 待办/笔记（多本子全量，当前本可切换） ---- */
  var items = (snap.todo && snap.todo.items) || [];
  function sourceLabel(kind, agent){
    return kind==='ai' ? 'AI'+(agent?' · '+agent:'') : '';
  }
  function todosOf(bookId){
    return items.filter(function(i){ return i.bookId===bookId && !i.deletedAt; })
      .sort(function(x,y){ return (y.sortMilli||0)-(x.sortMilli||0); })
      .map(function(i){ return {id:i.id, text:i.text, done:!!i.done,
        source:sourceLabel(i.sourceKind, i.sourceAgent)||undefined}; });
  }
  function trashTodosOf(bookId){
    return items.filter(function(i){ return i.bookId===bookId && i.deletedAt; })
      .map(function(i){ return {id:i.id, text:i.text, done:!!i.done,
        source:sourceLabel(i.sourceKind, i.sourceAgent)||undefined,
        deletedAt:fmtDateTime(Date.parse(i.deletedAt)||0)}; });
  }
  function notesOf(bookId){
    return (snap.notes||[]).filter(function(n){ return (n.bookId||'global-note')===bookId; })
      .map(function(n){ return {id:n.id, title:n.title, body:n.content,
        pinned:!!n.pinned, tags:n.tags||[], time:fmtDateTime(n.updatedAtMs),
        source:n.sourceLabel || sourceLabel(n.sourceKind, n.sourceAgent) || undefined}; });
  }
  function trashNotesOf(bookId){
    var alive = {};
    notesOf(bookId).forEach(function(n){ alive[n.id] = 1; });
    return items.filter(function(i){
        return i.bookId===bookId && i.deletedAt && !alive[i.id]; })
      .map(function(i){
        var nl = i.text.indexOf('\n');
        return {id:i.id, title:nl>=0?i.text.slice(0,nl):i.text,
          body:nl>=0?i.text.slice(nl+1):'', pinned:false,
          time:fmtDateTime(Date.parse(i.deletedAt)||0),
          deletedAt:fmtDateTime(Date.parse(i.deletedAt)||0)};
      });
  }
  function bookChips(kind){
    var chips = [{id:kind==='todo'?'global-todo':'global-note', name:'全局本', accountKey:null}];
    var known = {}; known[chips[0].id] = 1;
    (snap.accounts||[]).forEach(function(a){
      var key = a.providerId+':'+a.uuid, id = kind+':'+key;
      known[id] = 1;
      chips.push({id:id, name:a.alias||key, accountKey:key});
    });
    ((snap.todo && snap.todo.books)||[]).forEach(function(b){
      if(known[b.id] || b.kind!==kind) return;
      known[b.id] = 1;
      chips.push({id:b.id, name:b.title||b.ownerAgent||b.id, accountKey:b.accountKey||null});
    });
    return chips;
  }
  TODO_BOOKS = bookChips('todo').map(function(c){
    return {id:c.id, name:c.name, accountKey:c.accountKey,
      todos:todosOf(c.id), trash:trashTodosOf(c.id)}; });
  NOTE_BOOKS = bookChips('note').map(function(c){
    return {id:c.id, name:c.name, accountKey:c.accountKey,
      notes:notesOf(c.id), trash:trashNotesOf(c.id)}; });
  /* 待办本跟随当前会话自动变（真实版既有行为），不手动切换；
     群聊/无当前账号时保持上一本。缺本自动建（todo_open_book）。 */
  if(snap.activeAccount && !snap.activeGroupId){
    var followId = 'todo:'+snap.activeAccount.providerId+':'+snap.activeAccount.uuid;
    if(followId!==state.todoBookId){
      state.todoBookId = followId;
      state.todoShowTrash = false; state.todoEditId = null;
    }
    if(!((snap.todo && snap.todo.books)||[]).some(function(b){ return b.id===followId; })
       && !todoOpenAttemptedFor[followId]){
      todoOpenAttemptedFor[followId] = 1;
      cmd('todo_open_book',
          {accountKey:snap.activeAccount.providerId+':'+snap.activeAccount.uuid})
        .then(function(s2){ applySnapshot(s2, true); }).catch(function(){});
    }
  } else if(!TODO_BOOKS.some(function(b){ return b.id===state.todoBookId; })){
    state.todoBookId = todoBookId(snap);
  }
  /* 笔记本跟随当前会话自动变，与待办一致，不手动切换；
     群聊/无当前账号时保持上一本。缺本自动建（note_open_book）。 */
  if(snap.activeAccount && !snap.activeGroupId){
    var followNoteId = 'note:'+snap.activeAccount.providerId+':'+snap.activeAccount.uuid;
    if(followNoteId!==state.noteBookId){
      state.noteBookId = followNoteId;
      state.noteShowTrash = false; state.noteId = null; state.notePreview = false;
    }
    if(!((snap.todo && snap.todo.books)||[]).some(function(b){ return b.id===followNoteId; })
       && !noteOpenAttemptedFor[followNoteId]){
      noteOpenAttemptedFor[followNoteId] = 1;
      cmd('note_open_book',
          {accountKey:snap.activeAccount.providerId+':'+snap.activeAccount.uuid})
        .then(function(s2){ applySnapshot(s2, true); }).catch(function(){});
    }
  } else if(!NOTE_BOOKS.some(function(b){ return b.id===state.noteBookId; })){
    state.noteBookId = noteBookId(snap);
  }
  todoBookCurrent = state.todoBookId;
  noteBookCurrent = state.noteBookId;
  TODOS = todosOf(todoBookCurrent);
  TRASH_TODOS = trashTodosOf(todoBookCurrent);
  NOTES = notesOf(noteBookCurrent);
  TRASH_NOTES = trashNotesOf(noteBookCurrent);
  TEMPLATES = (snap.promptTemplates||[]).map(function(t){
    return {id:t.id, name:t.title, body:t.content, shortcut:t.shortcut||''}; });
  if(editingNote){
    var en = findNote(editingNote.id);
    if(en){
      if(editingNote.title!=null) en.title = editingNote.title;
      if(editingNote.body!=null) en.body = editingNote.body;
    }
  }
  prevTodoSnap = {
    todos: TODOS.map(function(t){ return {id:t.id,text:t.text,done:t.done}; }),
    trashTodos: TRASH_TODOS.map(function(t){ return {id:t.id}; }),
    notes: NOTES.map(function(n){ return {id:n.id,title:n.title,body:n.body,pinned:n.pinned,tags:n.tags}; }),
    trashNotes: TRASH_NOTES.map(function(n){ return {id:n.id}; })
  };
  var todo = snap.todo || {};
  if(!todo.lastError && todo.lastSyncMs){
    state.syncState = 'synced';
    state.syncTime = fmtSessionTime(todo.lastSyncMs);
    state.unsynced = (todo.outbox||[]).length;
  } else if(todo.lastError){
    state.syncState = 'dirty';
    state.unsynced = (todo.outbox||[]).length;
  }

  if(!state.settings) SETTINGS = settingsFromSnapshot(snap);
  /* 整页（代理池/通讯录）广播去重：后端 stateVersion 每次生成
     snapshot 都递增，前端按版本去不了重；工作状态/胶囊文字等
     广播与整页内容无关时，旧逻辑每次都全量 innerHTML 重建整页
     + bind 全部行，滚动中反复重建就是卡死感。整页无浮层时按
     可见内容签名去重，签名没变不重建（本地动作走 render 直达，
     不受影响；签名含测速/额度/在线/工作状态，变了照常重建）。 */
  var pageOnly = !FLOAT_MODE && (state.view==='pools' || state.view==='contacts')
    && !state.modal && !state.settings && !state.cmd && !state.panel
    && !state.drawer && !state.plus && !state.loadingId;
  if(pageOnly && !forceRender){
    var sig = JSON.stringify([
      /* working/statusTexts 只在会话列表可见，整页不进签名，
         否则回复期间胶囊文字广播仍每次重建整页 */
      state.view, state.theme, state.activeId, state.openIds,
      state.testingIds,
      state.testingAll,
      NODES.map(function(n){ return [n.id,n.name,n.proto,n.source,n.port,
        n.latency,n.state,n.enabled]; }),
      SUBS.map(function(x){ return [x.id,x.name,x.updated,x.autoSelect]; }),
      ACCOUNTS.map(function(a){ return [a.id,a.name,a.prov,a.tag,a.email,
        a.proxy,a.state,a.quota?a.quota.text:'',a.unread]; }),
      PROVIDERS.map(function(x){ return [x.id,x.label]; })
    ]);
    if(sig === lastPageSnapSig){ adapterAfterRender(); return; }
    lastPageSnapSig = sig;
  } else {
    lastPageSnapSig = null;
  }
  if(forceRender || (!state.modal && !state.settings)) render();
  else adapterAfterRender();
}
function refreshSnapshot(){
  return fetchSnapshot().then(function(s){ applySnapshot(s); }).catch(function(e){ console.error('snapshot apply failed', e); });
}
function runCmd(name, args, okMsg){
  return cmd(name, args).then(function(snap){
    applySnapshot(snap, true);
    if(okMsg) toast(okMsg);
    return snap;
  }).catch(function(e){ toast('操作失败：'+e); refreshSnapshot(); throw e; });
}

/* ---- 会话动作 ---- */
function adapterOpenChat(id){
  var p = parseSpaceId(id); if(!p) return;
  var b = bridge();
  if(b){
    b.clearUnread(p.kind==='external' ? 'acc:'+p.providerId+':'+p.uuid : id);
    b.touch(p.kind==='external' ? 'acc:'+p.providerId+':'+p.uuid : id);
  }
  lastActiveAt[id] = Date.now();
  joinOnlineList(acc(id)); /* first open joins at end; click never reorders */
  /* 切入闲置刷新：闲置>5min、非生成、无草稿才原地刷新（定案刷新原地） */
  var idleMs = Date.now() - idleSince;
  var shouldRefresh = SETTINGS.autoRefresh && idleMs > 5*60000 &&
    p.kind==='account' && !state.generating[id] && !(state.working && state.working[id]) && !(state.drafts[id]||'').trim() &&
    Date.now() - lastSwitchAt > 1000;
  idleSince = Date.now(); lastSwitchAt = Date.now();
  var firstOpen = p.kind!=='group' && state.openIds.indexOf(id)<0;
  var loadStartedAt = Date.now();
  if(firstOpen) setStageLoading(id);
  var done = p.kind==='group'
    ? cmd('select_group_chat', {groupId:p.groupId})
    : cmd('switch_account', {providerId:p.providerId, uuid:p.uuid});
  return done.then(function(snap){
    if(firstOpen) clearStageLoading(id, 600, loadStartedAt);
    applySnapshot(snap, true);
    if(shouldRefresh && state.openIds.indexOf(id)>=0){
      cmd('reload_account', {providerId:p.providerId, uuid:p.uuid})
        .then(function(s2){ applySnapshot(s2, true); toast('闲置超过 5 分钟，已原地刷新'); })
        .catch(function(){});
    }
  }).catch(function(e){
    if(firstOpen) clearStageLoading(id, 0, loadStartedAt);
    toast('打开失败：'+e); refreshSnapshot();
  });
}
function adapterCloseSession(id){
  if(state.loadingId===id) setStageLoading(null);
  var p = parseSpaceId(id);
  if(!p || p.kind!=='account') return true;
  var a = acc(id);
  state.openIds = state.openIds.filter(function(x){ return x!==id; });
  render();
  cmd('close_account_page', {providerId:p.providerId, uuid:p.uuid})
    .then(function(snap){
      applySnapshot(snap, true);
      toast('已关闭「'+(a?a.name:'')+'」，页面已释放，账号还在');
    })
    .catch(function(e){ toast('关闭失败：'+e); refreshSnapshot(); });
  return true;
}
function adapterRemoveAccount(id){
  var p = parseSpaceId(id); if(!p) return true;
  var a = acc(id);
  state.modal = null; state.drawer = false;
  if(p.kind==='group')
    runCmd('delete_group_chat', {groupId:p.groupId}, '已解散「'+a.name+'」').catch(function(){});
  else if(p.kind==='external')
    runCmd('delete_external_agent', {id:p.uuid}, '已移除「'+a.name+'」').catch(function(){});
  else
    runCmd('remove_account', {providerId:p.providerId, uuid:p.uuid},
      '已移除「'+a.name+'」').catch(function(){});
  return true;
}
function adapterSendChatMessage(kind, text, extra1, extra2){
  var a = acc(state.activeId); if(!a) return true;
  var p = parseSpaceId(a.id);
  if(p.kind==='group'){
    if(kind!=='text'){
      if(IS_PREVIEW) return false;
      toast('语音还没接真接口，附件用回形针选真文件');
      state.modal = null; render();
      return true;
    }
    state.drafts[a.id] = ''; state.modal = null;
    if(!CHATS[a.id]) CHATS[a.id] = [];
    CHATS[a.id].push(['me','',text]);
    render();
    cmd('send_group_message', {groupId:p.groupId, content:text,
      targetMembers:null, autoChannels:null})
      .then(function(snap){ applySnapshot(snap, true); })
      .catch(function(e){ toast('发送失败：'+e); refreshSnapshot(); });
    return true;
  }
  if(IS_PREVIEW) return false; /* 预览假回复演示 */
  toast('请在账号网页里发送');
  state.modal = null; render();
  return true;
}
function adapterRefresh(){
  var a = acc(state.activeId); if(!a){ refreshSnapshot(); return; }
  var p = parseSpaceId(a.id);
  if(p.kind==='account' && state.openIds.indexOf(a.id)>=0){
    cmd('reload_account', {providerId:p.providerId, uuid:p.uuid})
      .then(function(snap){ applySnapshot(snap, true); toast('已原地刷新到最新'); })
      .catch(function(e){ toast('刷新失败：'+e); });
  } else if(a.state==='offline'){
    toast('登录态已失效，在详情里重新登录');
  } else {
    refreshSnapshot().then(function(){ toast('已原地刷新到最新'); });
  }
}
function adapterPinToggle(id){
  var pins = pinnedIds();
  var a = ACCOUNTS.filter(function(x){ return x.id===id; })[0];
  if(a && a.pinned) pins.add(id); else pins.delete(id);
  savePinnedIds(pins);
}

/* ---- 代理 ---- */
function poolById(id){
  return ((SNAP && SNAP.proxyPools) || []).filter(function(p){ return p.id===id; })[0] || null;
}
function savePool(pool, patch){
  var args = {
    id: pool ? pool.id : null,
    name: patch.name != null ? patch.name : (pool ? pool.name : '代理池'),
    rawProxies: patch.rawProxies != null ? patch.rawProxies : (pool ? pool.proxies : []),
    timezone: patch.timezone !== undefined ? patch.timezone : (pool ? (pool.timezone || null) : null),
    accountKeys: (SNAP.accounts||[]).filter(function(a){
        return pool && a.proxyPoolId===pool.id; })
      .map(function(a){ return {providerId:a.providerId, uuid:a.uuid}; }),
    subscriptionUrl: patch.subscriptionUrl !== undefined ? patch.subscriptionUrl
      : (pool ? (pool.subscriptionUrl || null) : null),
    nodeFilter: pool ? (pool.nodeFilter || null) : null,
    subscriptionNodes: patch.subscriptionNodes !== undefined ? patch.subscriptionNodes
      : (pool && pool.subscriptionNodes && pool.subscriptionNodes.length
          ? pool.subscriptionNodes : null),
    bypassTun: patch.bypassTun !== undefined ? patch.bypassTun : (pool ? pool.bypassTun !== false : true),
    dynamicRotating: pool ? !!pool.dynamicRotating : false,
    autoBest: patch.autoBest !== undefined ? patch.autoBest : (pool ? !!pool.autoBest : false)
  };
  return cmd('save_proxy_pool', args);
}
function adapterTestNodes(ids, doneMsg){
  var all = !ids;
  if(all && state.testingAll) return true;
  var targets = (ids ? NODES.filter(function(n){ return ids.indexOf(n.id)>=0; })
                     : NODES.slice())
    .filter(function(n){ return nodeEnabled(n) && !state.testingIds[n.id]; });
  if(!targets.length){
    if(!NODES.length) toast('还没有代理节点');
    return true;
  }
  targets.forEach(function(n){ state.testingIds[n.id] = true; });
  if(all) state.testingAll = true;
  render();
  function finish(){
    targets.forEach(function(n){ delete state.testingIds[n.id]; });
    if(all) state.testingAll = false;
    return refreshSnapshot();
  }
  var job;
  if(all){
    /* 全池测速走后端整池轮次（自动选优随之更新） */
    var poolIds = [];
    targets.forEach(function(n){ if(poolIds.indexOf(n.poolId)<0) poolIds.push(n.poolId); });
    job = Promise.all(poolIds.map(function(poolId){
      return invoke('run_proxy_pool_speed_test', {poolId:poolId, force:true})
        .then(function(res){
          (res||[]).forEach(function(r){
            var nid = poolId+':'+r.nodeId;
            if(typeof r.latencyMs==='number') latencyCache[nid] = r.latencyMs;
            NODES.forEach(function(n){
              if(n.poolId===poolId && n.name===r.name && typeof r.latencyMs==='number')
                latencyCache[n.id] = r.latencyMs;
            });
          });
        }).catch(function(){});
    })).then(function(){
      /* 全池测速同时重新解析本地端口节点的出口 IP（整池轮次只测
         延迟不解析出口，本地节点逐个经本地代理补解析，行上
         testing 态保持「节点 IP 解析中…」直到完成） */
      var seenLocal = {};
      return Promise.all(targets.filter(isLocalNode).map(function(n){
        var link = localProxyLink(n.proto, n.host, n.port, n.user, n.pass);
        var key = exitKeyOf(n.proto, n.host, n.port);
        if(!link || seenLocal[key]) return null;
        seenLocal[key] = 1;
        return resolveLocalExitReal(link, n.proto, n.host, n.port);
      }));
    });
  } else {
    /* 单点测速只测这一个节点（test_proxy_pool 传单节点），
       不触发全池轮次、不动其他节点延迟与自动选优。 */
    job = Promise.all(targets.map(function(n){
      var pool = poolById(n.poolId);
      var subNode = pool ? (pool.subscriptionNodes||[]).filter(function(x){
        return x.id===n.nodeId; })[0] : null;
      var providerId = ((SNAP && SNAP.accounts||[]).filter(function(a){
        return a.providerId!=='xiaodou'; })[0] || {}).providerId || 'Muse';
      return invoke('test_proxy_pool', {
        providerId:providerId,
        /* 本地节点用干净构造链接测（原链接可能带 #名称，后端拒绝） */
        rawProxies: subNode ? []
          : [isLocalNode(n) && localProxyLink(n.proto, n.host, n.port, n.user, n.pass)
              ? localProxyLink(n.proto, n.host, n.port, n.user, n.pass) : n.link],
        subscriptionNodes: subNode ? [subNode] : null,
        bypassTun: pool ? pool.bypassTun !== false : true,
        enableIpv6: null
      }).then(function(res){
        var r = (res||[])[0];
        if(r && typeof r.latencyMs==='number') latencyCache[n.id] = r.latencyMs;
        else if(r && r.ok===false) delete latencyCache[n.id];
        /* 本地端口节点测速同时重新解析出口 IP：手动节点后端已在
           结果里带 exitIp；订阅里的本地节点走 sing-box 测延迟、
           结果无出口，再经本地端口链接补解析一次 */
        if(isLocalNode(n)){
          if(r && r.exitIp) cacheExit(n.proto, n.host, n.port, r.exitIp, r.exitLocation||'');
          else {
            var link = localProxyLink(n.proto, n.host, n.port, n.user, n.pass);
            if(link) return resolveLocalExitReal(link, n.proto, n.host, n.port);
          }
        }
        return null;
      });
    }));
  }
  job.then(finish).then(function(){
    render();
    toast(doneMsg || '测速完成');
  }).catch(function(e){
    targets.forEach(function(n){ delete state.testingIds[n.id]; });
    if(all) state.testingAll = false;
    render();
    toast('测速失败：'+e);
  });
  return true;
}
function adapterToggleNode(id){
  var n = node(id); if(!n) return;
  var pool = poolById(n.poolId); if(!pool) return;
  var nodes = (pool.subscriptionNodes||[]).map(function(x){
    var c = Object.assign({}, x);
    if(x.id===n.nodeId) c.enabled = !(x.enabled!==false);
    return c;
  });
  savePool(pool, {subscriptionNodes:nodes})
    .then(function(snap){
      applySnapshot(snap, true);
      toast((n.enabled?'已停用「':'已启用「')+n.name+'」');
    })
    .catch(function(e){ toast('操作失败：'+e); refreshSnapshot(); });
}
function adapterDeleteNode(id){
  var n = node(id); if(!n) return;
  var pool = poolById(n.poolId);
  confirmModal('删除节点',
    '删除「'+n.name+'」后，绑定它的账号由后端处理。' +
    (n.source!=='manual' ? '它来自订阅，下次更新订阅时可能重新出现；想长期不用，停用它即可。' : ''),
    '删除', true, function(){
      state.modal = null;
      if(!pool){ render(); return; }
      var patch;
      if(n.source==='manual'){
        patch = {rawProxies:(pool.proxies||[]).filter(function(_, i){ return i!==n.manualIdx; })};
      } else {
        patch = {subscriptionNodes:(pool.subscriptionNodes||[]).filter(function(x){
          return x.id!==n.nodeId; })};
      }
      savePool(pool, patch)
        .then(function(snap){ applySnapshot(snap, true); toast('已删除节点「'+n.name+'」'); })
        .catch(function(e){ toast('删除失败：'+e); refreshSnapshot(); });
    });
}
function adapterDeleteSub(id){
  var sb = sub(id); if(!sb) return;
  var count = subNodes(id).length;
  confirmModal('删除订阅',
    '删除订阅「'+sb.name+'」会同时移除它的 '+count+' 个节点，绑定这些节点的账号由后端处理。',
    '删除', true, function(){
      state.modal = null;
      runCmd('delete_proxy_pool', {poolId:id}, '已删除订阅「'+sb.name+'」').catch(function(){});
    });
}
function adapterNodeSave(){
  var m = state.modal; if(!m) return;
  var name = ((document.getElementById('node-name')||{}).value||'').trim();
  var host = ((document.getElementById('node-host')||{}).value||'').trim();
  var port = parseInt((document.getElementById('node-port')||{}).value, 10);
  if(!name || !host || !port){ toast('名称、服务器地址和端口都要填'); return; }
  var linkVal = ((document.getElementById('node-link')||{}).value||'').trim();
  var user = (document.getElementById('node-user')||{}).value||'';
  var pass = (document.getElementById('node-pass')||{}).value||'';
  var proto = (m.proto||'SOCKS5').toLowerCase();
  var link = linkVal || (proto+'://'+(user?(encodeURIComponent(user)+
    (pass?':'+encodeURIComponent(pass):'')+'@'):'')+host+':'+port+
    '#'+encodeURIComponent(name));
  if(m.id){
    var n = node(m.id);
    if(!n){ state.modal = null; render(); return; }
    if(n.source!=='manual'){
      toast('订阅节点不能改名改址（后端无此接口），可停用或删除');
      return;
    }
    var pool = poolById(n.poolId);
    var lines = (pool.proxies||[]).slice();
    lines[n.manualIdx] = link;
    state.modal = null;
    savePool(pool, {rawProxies:lines,
      timezone:m.tzVal || pool.timezone || null,
      bypassTun:m.bypassVal!=null ? !!m.bypassVal : pool.bypassTun!==false})
      .then(function(snap){
        applySnapshot(snap, true); toast('已保存节点「'+name+'」');
        if(isLocalHost(host)){
          var ll = localProxyLink(proto, host, port, user, pass);
          if(ll) resolveLocalExitReal(ll, proto, host, port)
            .then(function(){ render(); });
        }
      })
      .catch(function(e){ toast('保存失败：'+e); refreshSnapshot(); });
    return;
  }
  state.modal = null; state.view = 'pools';
  var pools = (SNAP && SNAP.proxyPools) || [];
  var target = pools.filter(function(p){ return !p.subscriptionUrl; })[0] || pools[0] || null;
  var patch = {rawProxies: target ? (target.proxies||[]).concat([link]) : [link],
      timezone:m.tzVal || (target?target.timezone:null) || null,
      bypassTun:m.bypassVal!=null ? !!m.bypassVal : true};
  if(!target) patch.name = '手动节点';
  savePool(target, patch)
    .then(function(snap){
      applySnapshot(snap, true);
      toast('节点「'+name+'」已添加');
      var added = NODES.filter(function(x){ return x.name===name; })[0];
      if(added) adapterTestNodes([added.id], '节点「'+name+'」已添加并测速');
    })
    .catch(function(e){ toast('添加失败：'+e); refreshSnapshot(); });
}
function adapterFetchSub(m){
  /* 订阅 URL：真拉取解析（删空间 demo 假节点） */
  var url = (m.subText||'').trim();
  m.parseError = '';
  invoke('fetch_subscription_nodes', {source:url}).then(function(fetched){
    if(state.modal!==m) return;
    var known = SUBS.filter(function(x){ return x.url===url; })[0];
    if(known && !m.existingSubId){
      m.existingSubId = known.id;
      if(!m.name) m.name = known.name;
    }
    m.previewKind = /^https?:\/\//.test(url) ? 'url' : (url.indexOf('proxies:')>=0?'clash':'base64');
    m.previewBad = 0; m.previewUrl = /^https?:\/\//.test(url) ? url : '';
    m.fetchedNodes = fetched || [];
    m.preview = (fetched||[]).map(function(n){
      var exist = NODES.filter(function(x){
        return x.poolId===m.existingSubId && x.nodeId===n.id; })[0];
      return {name:n.name, proto:PROTO_LABEL[(n.protocol||'').toLowerCase()] ||
          (n.protocol||'').toUpperCase(),
        host:n.server, port:n.port, user:'', pass:'', link:'',
        dup:false, inSub:!!exist, sel:exist ? nodeEnabled(exist) : n.enabled!==false,
        fetchedId:n.id};
    });
    if(!m.preview.length) m.parseError = '订阅里没有解析到节点。';
    resolvePreviewLocalExits(m);
    render();
    if(m.preview.length) toast('解析到 '+m.preview.length+' 个节点，勾选要启用的');
  }).catch(function(e){
    if(state.modal!==m) return;
    m.preview = null;
    m.parseError = '订阅拉取失败：'+e;
    render();
  });
}
function adapterApplyImport(m){
  captureImportInputs(m);
  var sel = m.preview.filter(function(x){ return x.sel; });
  state.modal = null; state.view = 'pools';
  if((m.tab||'sub')==='links'){
    var lines = sel.map(function(x){ return x.link; }).filter(Boolean);
    var pools = (SNAP && SNAP.proxyPools) || [];
    var target = pools.filter(function(p){ return !p.subscriptionUrl; })[0] || pools[0] || null;
    var patch = {rawProxies: target ? (target.proxies||[]).concat(lines) : lines};
    if(!target) patch.name = '手动节点';
    savePool(target, patch)
      .then(function(snap){ applySnapshot(snap, true); toast('已导入 '+lines.length+' 个节点'); })
      .catch(function(e){ toast('导入失败：'+e); refreshSnapshot(); });
    return true;
  }
  if(m.fetchedNodes){
    var nodes = m.fetchedNodes.map(function(n, i){
      var c = Object.assign({}, n);
      c.enabled = !!(m.preview[i] && m.preview[i].sel);
      return c;
    });
    var pool = m.existingSubId ? poolById(m.existingSubId) : null;
    var name = (m.name||'').trim();
    if(!name && !pool){
      try{ name = new URL(m.previewUrl).hostname; }catch(e){ name = '导入的订阅'; }
    }
    savePool(pool, {name:name || (pool?pool.name:'导入的订阅'),
      subscriptionUrl:m.previewUrl, subscriptionNodes:nodes,
      rawProxies: pool ? pool.proxies : []})
      .then(function(snap){
        applySnapshot(snap, true);
        toast('订阅已'+(pool?'更新':'导入')+'：启用 '+sel.length+'/'+m.preview.length+' 个节点');
      })
      .catch(function(e){ toast('导入失败：'+e); refreshSnapshot(); });
    return true;
  }
  toast('没有可导入的节点');
  return true;
}

/* ---- 待办/笔记 diff 同步（空间本地模型 → 真命令） ---- */
function adapterSyncCycle(){
  /* sync pill 先行，diff 防抖回放 */
  if(!hubConfigured()){
    if(state.syncState!=='dirty'){ state.unsynced++; state.syncState='dirty'; }
    updateSyncPill();
  } else {
    state.syncState = 'syncing'; updateSyncPill();
  }
  clearTimeout(syncDiffTimer);
  syncDiffTimer = setTimeout(runTodoDiff, 450);
}
function runTodoDiff(){
  if(syncDiffRunning){ syncDiffQueued = true; return; }
  if(!prevTodoSnap) return;
  syncDiffRunning = true;
  var prev = prevTodoSnap;
  var curTodos = TODOS.slice(), curTrashT = TRASH_TODOS.slice();
  var curNotes = NOTES.slice(), curTrashN = TRASH_NOTES.slice();
  var jobs = [];
  var prevTodoById = {}, prevNoteById = {};
  prev.todos.forEach(function(t){ prevTodoById[t.id] = t; });
  prev.notes.forEach(function(n){ prevNoteById[n.id] = n; });
  var curTodoIds = {}, curNoteIds = {};
  curTodos.forEach(function(t){
    curTodoIds[t.id] = 1;
    var p = prevTodoById[t.id];
    if(!p){
      if(prev.trashTodos.some(function(x){ return x.id===t.id; }))
        jobs.push(['todo_restore_item', {itemId:t.id}]);
      else jobs.push(['todo_add_item', {bookId:todoBookCurrent, text:t.text}]);
      if(t.done) jobs.push(['__done_after_add__', t]);
    } else if(p.text!==t.text || p.done!==t.done){
      jobs.push(['todo_update_item', {itemId:t.id, text:t.text, done:t.done}]);
    }
  });
  curTrashT.forEach(function(t){
    curTodoIds[t.id] = 1;
    if(prevTodoById[t.id]) jobs.push(['todo_delete_item', {itemId:t.id}]);
  });
  prev.todos.concat(prev.trashTodos).forEach(function(t){
    if(!curTodoIds[t.id] && prev.trashTodos.some(function(x){ return x.id===t.id; }))
      jobs.push(['todo_purge_item', {itemId:t.id}]);
  });
  curNotes.forEach(function(n){
    curNoteIds[n.id] = 1;
    var p = prevNoteById[n.id];
    if(!p){
      if(prev.trashNotes.some(function(x){ return x.id===n.id; }))
        jobs.push(['todo_restore_item', {itemId:n.id}]);
      else if(n.title.trim() || n.body.trim())
        jobs.push(['upsert_note', {title:n.title, content:n.body,
          tags:n.tags||[], pinned:!!n.pinned, bookId:noteBookCurrent}]);
    } else if(p.title!==n.title || p.body!==n.body || p.pinned!==n.pinned){
      jobs.push(['upsert_note', {id:n.id, title:n.title, content:n.body,
        tags:n.tags||p.tags||[], pinned:!!n.pinned, bookId:noteBookCurrent}]);
    }
  });
  curTrashN.forEach(function(n){
    curNoteIds[n.id] = 1;
    if(prevNoteById[n.id]) jobs.push(['delete_note', {noteId:n.id}]);
  });
  prev.notes.concat(prev.trashNotes).forEach(function(n){
    if(!curNoteIds[n.id] && prev.trashNotes.some(function(x){ return x.id===n.id; }))
      jobs.push(['todo_purge_item', {itemId:n.id}]);
  });
  var chain = Promise.resolve(), lastSnap = null;
  jobs.forEach(function(job){
    chain = chain.then(function(){
      if(job[0]==='__done_after_add__'){
        /* 新增即完成（撤销恢复等）：按文本找刚建的条目再标记 */
        var items = (lastSnap && lastSnap.todo && lastSnap.todo.items) || [];
        var found = items.filter(function(i){
          return i.bookId===todoBookCurrent && i.text===job[1].text && !i.done; })[0];
        if(found) return cmd('todo_update_item',
          {itemId:found.id, text:found.text, done:true})
          .then(function(s){ lastSnap = s; });
        return null;
      }
      return cmd(job[0], job[1]).then(function(s){ lastSnap = s; });
    });
  });
  chain.then(function(){
    syncDiffRunning = false;
    if(lastSnap) applySnapshot(lastSnap, true);
    if(hubConfigured()){
      state.syncState = 'synced'; state.syncTime = nowTime(); state.unsynced = 0;
      updateSyncPill();
    }
    if(syncDiffQueued){ syncDiffQueued = false; runTodoDiff(); }
  }).catch(function(e){
    syncDiffRunning = false;
    toast('同步失败：'+e);
    refreshSnapshot();
  });
}
/* 左栏面板替代真悬浮：主窗不再 open_stack_float_window /
   open_notes_float_window（后端命令保留不用）。closeStackFloat
   只服务遗留 ?float= 子窗口自身的关闭按钮/Esc。 */
function closeStackFloat(){
  if(FLOAT_MODE){
    if(IS_TAURI) invoke('window_control', {action:'close'}).catch(function(){});
    else window.dispatchEvent(new Event('stack-float-preview-close'));
    return;
  }
  if(state.panel==='dl') markDlAutoClosed();
  state.panel = null; state.cmd = false; state.drawer = false;
  render();
}
function adapterSyncNow(){
  if(!hubConfigured()) return false;
  state.syncState = 'syncing'; updateSyncPill();
  cmd('todo_sync_now').then(function(snap){
    applySnapshot(snap, true);
    toast('已同步到资源中心');
  }).catch(function(e){ toast('同步失败：'+e); refreshSnapshot(); });
  return true;
}

/* ---- 设置保存 ---- */
function adapterSaveSettings(){
  var prev = (SNAP && SNAP.settings) || {};
  function langOut(v){ return v==='zh' ? 'zh-CN' : v; }
  var args = {
    minimizeToTray: !!SETTINGS.tray,
    preventSleep: !!SETTINGS.preventSleep,
    telemetryEnabled: false,
    globalShortcut: (SETTINGS.globalShortcut||'').trim(),
    autoApprove: !!SETTINGS.autoApprove,
    isolateSameProxyKeepAlive: prev.isolateSameProxyKeepAlive || false,
    maxWarmDesktopViews: prev.maxWarmDesktopViews,
    idleReclaimMins: prev.idleReclaimMins,
    silentSyncIntervalMins: SETTINGS.syncIntervalMin|0,
    enableProtocolTransport: false,
    uiZoomPercent: SETTINGS.uiZoom|0,
    replyNotificationEnabled: !!SETTINGS.replyNotify,
    replySoundEnabled: !!SETTINGS.replySound,
    replySoundPreset: SETTINGS.soundPreset,
    replySoundVolume: SETTINGS.soundVolume|0,
    replySoundCustomName: customSoundDirty
      ? (SETTINGS.customSound || null) : (prev.replySoundCustomName || null),
    replySoundCustomDataUrl: customSoundDirty
      ? customSoundDataUrl : (prev.replySoundCustomDataUrl || null),
    clearReplySoundCustom: customSoundDirty && !SETTINGS.customSound,
    notifyOnlyWhenBackground: !!SETTINGS.notifyBgOnly,
    feishuNotifyEnabled: !!SETTINGS.feishuNotify,
    feishuWebhook: (SETTINGS.feishuWebhook||'').replace(/\s+/g,''),
    downloadDirectory: SETTINGS.downloadDir !== (prev.downloadDirectory||'')
      ? SETTINGS.downloadDir : undefined,
    translationEngine: SETTINGS.translationEngine,
    translationTargetLang: langOut(SETTINGS.translationLang),
    translationSecondaryLang: langOut(SETTINGS.translationSecondary),
    translationMuseUuids: prev.translationMuseUuids || []
  };
  saveAppearance(); saveLocalSettings();
  try{
    localStorage.setItem('maam.desktop.chatSortMode', SETTINGS.sort);
    localStorage.setItem('maam_language', SETTINGS.language==='en' ? 'en' : 'zh-CN');
  }catch(e){}
  invoke('set_app_language', {language: SETTINGS.language==='en' ? 'en' : 'zh-CN'})
    .catch(function(){});
  cmd('update_app_settings', args).then(function(snap){
    var jobs = [];
    var prevRelay = prev.relayProxy || {};
    if(!!SETTINGS.relayEnable !== !!prevRelay.enabled ||
       (SETTINGS.relayUrl||'') !== (prevRelay.manualUrl||'')){
      jobs.push(invoke('update_relay_proxy_settings', {
        enabled:!!SETTINGS.relayEnable,
        poolId:prevRelay.poolId || null,
        nodeId:prevRelay.poolId ? (prevRelay.nodeId || null) : null,
        manualUrl:prevRelay.poolId ? null : ((SETTINGS.relayUrl||'').trim() || null),
        bypassTun:prevRelay.bypassTun!==false,
        enableIpv6:!!prevRelay.enableIpv6
      }).then(function(s2){ snap = s2; }));
    }
    var prevBridge = prev.browserBridge || {};
    if(!!SETTINGS.browserBridge !== !!prevBridge.enabled ||
       String(SETTINGS.bridgePort||'') !== String(prevBridge.port||17865)){
      jobs.push(invoke('update_browser_bridge_config', {
        enabled:!!SETTINGS.browserBridge,
        port:Math.min(65535, Math.max(1024, parseInt(SETTINGS.bridgePort,10)||17865)),
        maxAgentSteps:prevBridge.maxAgentSteps || 12,
        requireApprovalForSensitive:prevBridge.requireApprovalForSensitive!==false,
        regenerateToken:false
      }).then(function(r){ if(r && r.snapshot) snap = r.snapshot; }));
    }
    var prevCu = prev.computerUse || {};
    var approval = SETTINGS.computerApprove ? 'always_ask'
      : (prevCu.approvalMode && prevCu.approvalMode!=='always_ask'
          ? prevCu.approvalMode : 'auto_gui_ask_shell');
    if(!!SETTINGS.computerControl !== !!prevCu.enabled || approval !== prevCu.approvalMode){
      jobs.push(invoke('update_computer_use_settings', {settings:{
        enabled:!!SETTINGS.computerControl, approvalMode:approval,
        maxSteps:prevCu.maxSteps || 20,
        appBlocklist:prevCu.appBlocklist || [],
        appAllowlist:prevCu.appAllowlist || [],
        allowRemoteControl:!!prevCu.allowRemoteControl,
        serializeShellAndFile:!!prevCu.serializeShellAndFile,
        localBrainAgentId:prevCu.localBrainAgentId || null,
        localBrainAgentKeys:prevCu.localBrainAgentKeys || []
      }}).then(function(s2){ snap = s2; }));
    }
    if(SETTINGS.relayToken) toast('中转令牌后端不存（中转是全局前置线路），已忽略');
    return Promise.all(jobs).then(function(){ return snap; });
  }).then(function(snap){
    customSoundDirty = false;
    state.settings = false; state.setQuery = '';
    applySnapshot(snap, true);
    toast('设置已保存');
  }).catch(function(e){ toast('保存失败：'+e); });
}
function adapterSettingsCancel(){
  if(SNAP) SETTINGS = settingsFromSnapshot(SNAP);
}
function adapterTheme(mode){
  var real = mode==='auto' ? 'system' : mode;
  try{ localStorage.setItem('maam_theme_mode', real); }catch(e){}
  var dark = mode==='dark' ||
    (mode==='auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  invoke('set_app_theme', {mode:real, effectiveDark:dark}).catch(function(){});
}
function adapterUiZoom(){
  invoke('set_ui_zoom', {zoomPercent:SETTINGS.uiZoom|0, persist:true})
    .then(function(snap){ if(snap) SNAP = snap; })
    .catch(function(){});
}

/* ---- 账号弹窗 / 新增 / 群聊 ---- */
function proxyPickArgs(pick){
  if(!pick || pick==='direct')
    return {proxyUrl:'', proxyPoolId:'', proxyPoolNodeId:''};
  if(pick.indexOf('auto:')===0){
    var apid = pick.slice(5);
    return {proxyUrl:'', proxyPoolId:apid==='manual' ? (MANUAL_POOL.realPoolId||'') : apid,
      proxyPoolNodeId:''};
  }
  if(pick.indexOf('url:')===0)
    return {proxyUrl:pick.slice(4), proxyPoolId:'', proxyPoolNodeId:''};
  var n = node(pick);
  if(n) return {proxyUrl:'', proxyPoolId:n.poolId,
    /* 手动节点固定也要传 manual:{raw}，传空会被后端当池内自动 */
    proxyPoolNodeId:n.source==='manual' ? 'manual:'+n.link : n.nodeId};
  return {proxyUrl:'', proxyPoolId:'', proxyPoolNodeId:''};
}
function adapterAccSave(){
  var m = state.modal; if(!m) return;
  var a = acc(m.id), p = parseSpaceId(m.id);
  var nameEl = document.getElementById('acc-name');
  var nameVal = nameEl ? nameEl.value : (m.nameVal||'');
  if(p.kind==='group'){
    state.modal = null;
    runCmd('update_group_chat', {groupId:p.groupId,
      name:nameVal.trim() || a.name,
      members:(a.members||[]).map(function(id){
        var mp = parseSpaceId(id);
        return {providerId:mp.providerId, uuid:mp.uuid};
      })}, '已保存群聊设置').catch(function(){});
    return;
  }
  var frontEl = document.getElementById('acc-front');
  var frontVal = (frontEl ? frontEl.value : (m.frontLink||'')).trim();
  var frontParsedSave = frontVal ? parseNodeLink(frontVal) : null;
  if(frontParsedSave) frontVal = frontParsedSave.link;
  if(frontVal && !frontParsedSave){
    m.frontLink = frontVal;
    m.frontStatus = {cls:'err', text:'前置代理链接无法识别，改好或清空后再保存。'};
    m.tab = 'proxy'; render();
    toast('前置代理链接无法识别');
    return;
  }
  var emailEl = document.getElementById('acc-email');
  var noteEl = document.getElementById('acc-note');
  var cookieEl = document.getElementById('acc-cookie');
  var cookieVal = cookieEl ? cookieEl.value.trim() : (m.cookieVal||'').trim();
  var args = Object.assign({
    providerId:p.providerId, uuid:p.uuid,
    alias:nameVal.trim() || a.name,
    loginEmail:emailEl ? emailEl.value.trim() : (m.emailVal!=null ? m.emailVal.trim() : a.email),
    accountNote:noteEl ? noteEl.value.trim() : (m.noteVal!=null ? m.noteVal.trim() : (a.note||'')),
    proxyViaRelay: !!frontVal,
    proxyRelayUrl: frontVal,
    proxySkipSystemProxy: !frontVal && !!(m.skipSys!=null ? m.skipSys : a.proxySkipSystemProxy)
  }, proxyPickArgs(m.proxyPick || a.proxy || 'direct'));
  state.modal = null;
  var pickVal = m.proxyPick || a.proxy || 'direct';
  var ensureAuto = Promise.resolve(null);
  if(pickVal.indexOf('auto:')===0){
    var pl = poolById(pickVal.slice(5)==='manual'
      ? MANUAL_POOL.realPoolId : pickVal.slice(5));
    if(pl && !pl.autoBest) ensureAuto = savePool(pl, {autoBest:true});
  }
  ensureAuto.then(function(){ return cmd('rename_account', args); }).then(function(snap){
    if(cookieVal){
      return cmd('import_account_cookies',
        {providerId:p.providerId, uuid:p.uuid, rawCookies:cookieVal});
    }
    return snap;
  }).then(function(snap){
    applySnapshot(snap, true);
    toast('已保存「'+a.name+'」的设置');
  }).catch(function(e){ toast('保存失败：'+e); refreshSnapshot(); });
}
function adapterNewAccount(){
  var m = state.modal; if(!m) return;
  if(m.prov==='ext'){
    var extName = ((document.getElementById('new-name')||{}).value||'').trim();
    var extAddr = ((document.getElementById('new-email')||{}).value||'').trim();
    var extKey = ((document.getElementById('new-key')||{}).value||'').trim();
    if(!extAddr){ toast('先填接口地址或本地命令'); return; }
    var isApi = /^https?:\/\//.test(extAddr);
    var parts = extAddr.split(/\s+/);
    state.modal = null;
    runCmd('upsert_external_agent', {
      id:null, kind:isApi?'openai_api':'local_cli',
      name:extName || (isApi?'中转 API':'本地 CLI'),
      baseUrl:isApi?extAddr:'', apiKey:isApi?extKey:'',
      model:isApi?'':extKey,
      command:isApi?'':parts[0], args:isApi?[]:parts.slice(1),
      workdir:null, providerPreset:null, supportsVision:false,
      enableComputerUse:false
    }, '已创建「'+(extName||'API/CLI 账号')+'」').catch(function(){});
    return;
  }
  var name = ((document.getElementById('new-name')||{}).value||'').trim();
  var email = document.getElementById('new-email')
    ? document.getElementById('new-email').value.trim() : '';
  var url = document.getElementById('new-url')
    ? document.getElementById('new-url').value.trim() : '';
  var proxy = document.getElementById('new-proxy')
    ? document.getElementById('new-proxy').getAttribute('data-dd-val') : 'direct';
  var cookie = m.login==='cookie' && document.getElementById('new-cookie')
    ? document.getElementById('new-cookie').value.trim() : '';
  var pick = proxyPickArgs(proxy);
  function create(providerId, alias){
    var args = Object.assign({
      providerId:providerId, alias:alias, timezone:'',
      rawCookies:cookie || undefined, loginEmail:email, accountNote:''
    }, pick);
    if(!pick.proxyPoolId) delete args.proxyPoolId;
    if(!pick.proxyPoolNodeId) delete args.proxyPoolNodeId;
    return cmd('add_account', args);
  }
  state.modal = null;
  var job;
  if(m.prov==='custom'){
    if(!url){ toast('先填站点地址'); state.modal = m; render(); return; }
    var host = '';
    try{ host = new URL(url).hostname; }catch(e){}
    job = invoke('add_custom_provider', {
      name:name || host || '自定义站点', shortName:(name||host||'自定义').slice(0,8),
      entryUrl:url, allowedHosts:host ? [host] : []
    }).then(function(snap){
      var provs = snap.providers || [];
      var created = provs[provs.length-1];
      if(!created) throw new Error('自定义站点创建后没找到平台');
      SNAP = snap;
      return create(created.id, name || created.name);
    });
  } else if(prov(m.prov).custom && prov(m.prov).providerId) {
    job = create(prov(m.prov).providerId, name);
  } else if(prov(m.prov).custom) {
    toast('这个平台还没绑定站点地址，先在左栏右键编辑里补地址');
    state.modal = m; render(); return;
  } else {
    job = create(providerOf(m.prov), name);
  }
  job.then(function(snap){
    applySnapshot(snap, true);
    toast(cookie ? '已用 Cookie 创建账号' : '账号已创建，打开页面登录');
    if(state.activeId) adapterOpenChat(state.activeId);
  }).catch(function(e){ toast('创建失败：'+e); refreshSnapshot(); });
}
function adapterNewGroup(){
  var m = state.modal; if(!m) return;
  if(!m.members || !m.members.length){ toast('先选至少一位成员'); return; }
  var name = ((document.getElementById('group-name')||{}).value||'').trim() || '多 AI 群聊';
  var members = m.members.map(function(id){
    var p = parseSpaceId(id);
    return {providerId:p.providerId, uuid:p.uuid};
  });
  state.modal = null;
  cmd('create_group_chat', {name:name, members:members})
    .then(function(snap){
      applySnapshot(snap, true);
      toast('已创建群聊「'+name+'」');
      var g = ACCOUNTS.filter(function(a){ return a.kind==='group' && a.name===name; })[0];
      if(g) adapterOpenChat(g.id);
    })
    .catch(function(e){ toast('创建失败：'+e); refreshSnapshot(); });
}
function adapterMemberChange(memberId, add){
  var a = acc(state.activeId), p = parseSpaceId(state.activeId);
  if(!a || p.kind!=='group') return;
  var members = (a.members||[]).filter(function(id){ return add || id!==memberId; });
  if(add && members.indexOf(memberId)<0) members.push(memberId);
  runCmd('update_group_chat', {groupId:p.groupId, name:a.name,
    members:members.map(function(id){
      var mp = parseSpaceId(id);
      return {providerId:mp.providerId, uuid:mp.uuid};
    })}, add ? '已加入群聊' : '已移出群聊').catch(function(){});
}

/* ---- 下载 ---- */
/* 下载开始主动弹出自有面板看过程（配合抑制 WebView2 默认下载 UI）；
   用户手动收起后本轮不再自动弹，下一个新下载再弹。 */
var dlAutoClosed = {};
function markDlAutoClosed(){
  DOWNLOADS.forEach(function(d){
    if(d.state==='downloading') dlAutoClosed[d.id] = true; });
}
function adapterDownloadEvent(ev){
  var entry = {id:ev.id, name:ev.filename,
    size:fmtBytes(ev.totalBytes || ev.receivedBytes),
    receivedText:fmtBytes(ev.receivedBytes || 0),
    receivedBytes:ev.receivedBytes || 0,
    totalBytes:ev.totalBytes || null,
    pct:ev.status==='completed' ? 100
      : ev.totalBytes ? Math.min(100, Math.round((ev.receivedBytes||0)/ev.totalBytes*100)) : 0,
    state:ev.status==='completed' ? 'done' : ev.status==='failed' ? 'failed' : 'downloading',
    from:''};
  var i = -1;
  DOWNLOADS.forEach(function(d, idx){ if(d.id===ev.id) i = idx; });
  var isNew = i<0;
  if(i>=0) DOWNLOADS[i] = Object.assign({}, DOWNLOADS[i], entry);
  else DOWNLOADS.unshift(entry);
  saveDownloads();
  if((ev.status==='started' || isNew) && ev.status!=='completed' && ev.status!=='failed'
     && !dlAutoClosed[ev.id]
     && !state.modal && !state.settings && state.view==='chats'
     && (FLOAT_KIND==='downloads' || !FLOAT_MODE)){
    /* 下载开始自动打开左栏下载面板看过程（配合抑制 WebView2 默认
       下载 UI）；手动收起后本轮不再自动弹，新下载再弹。 */
    state.plus = false;
    state.panel = 'dl';
    state.drawer = false;
    render();
  } else if(state.panel==='dl'){
    if(ev.status==='progress'){
      /* 200ms 进度只更新条与文案，不全量 render */
      var bar = document.querySelector('[data-dl-bar="'+ev.id+'"]');
      var subEl = document.querySelector('[data-dl-sub="'+ev.id+'"]');
      if(bar && entry.totalBytes) bar.style.width = entry.pct+'%';
      if(subEl) subEl.textContent = entry.totalBytes
        ? entry.size+' · '+entry.pct+'% · 下载中'
        : '已下载 '+entry.receivedText+' · 下载中';
      if(!bar) render();
    } else render();
  } else adapterAfterRender();
  if(ev.status==='completed'){ delete dlAutoClosed[ev.id]; if(FLOAT_KIND!=='downloads') toast('下载完成：'+ev.filename); }
  if(ev.status==='failed'){ delete dlAutoClosed[ev.id];
    if(FLOAT_KIND!=='downloads')
      toast('下载失败：'+ev.filename+(ev.error?'（'+ev.error+'）':'')); }
}
function adapterRevealDownload(id){
  invoke('reveal_downloaded_file', {downloadId:id})
    .catch(function(e){ toast('打开失败：'+e); });
}
function adapterOpenDownloadDir(){
  var done = DOWNLOADS.filter(function(d){ return d.state==='done'; })[0];
  if(done) adapterRevealDownload(done.id);
  else toast('下载目录：'+(SETTINGS.downloadDir || '系统默认下载目录'));
}

/* ---- overlay 几何：空间浮层打开时隐藏原生 WebView ---- */
var lastOverlayActive = null;
var lastGeoSig = null;
function adapterWindowChrome(){
  /* Windows 无边框窗口：空间顶栏没有拖动区/窗口按钮，适配层补。
     关闭走 window_control close，主窗真退出（进程结束不进托盘）。 */
  if(!SNAP || SNAP.platform!=='windows') return;
  var root = document.getElementById('stackspace-root');
  if(!root) return;
  var topbar = root.querySelector('.topbar');
  /* 空间顶栏自带 win-capsule 胶囊组：接真 window_control，不再注入旧按钮。
     关闭走 close，主窗真退出（进程结束不进托盘）。 */
  [['win-min','minimize'],['win-max','toggle_maximize'],['win-close','close']]
  .forEach(function(pair){
    var btn = document.getElementById(pair[0]);
    if(!btn || btn.__winBound) return;
    btn.__winBound = true;
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      invoke('window_control', {action:pair[1]}).catch(function(){});
    }, true);
    btn.addEventListener('mousedown', function(e){ e.stopPropagation(); });
  });
  [topbar, root.querySelector('.stage-head')].forEach(function(el){
    if(!el || el.__winDragBound) return;
    el.__winDragBound = true;
    el.addEventListener('mousedown', function(e){
      if(e.button!==0) return;
      if(e.target.closest('button,a,input,textarea,select,[role="button"],.win-capsule')) return;
      invoke('window_control', {action:e.detail===2?'toggle_maximize':'start_dragging'})
        .catch(function(){});
    });
  });
}
/* 左栏平台显隐：本地持久化（localStorage），全部/在线常驻不可关。 */
var RAIL_IDS = ['group','Muse','hark','gpt','gemini','ds','doubao','ext'];
function railVis(id){
  /* 豆包 / API·CLI 默认不进左栏（空间定案），点「+」可加回；
     用户显式开关过的以持久化为准。 */
  var def = id!=='doubao' && id!=='ext';
  try{
    var raw = localStorage.getItem('stack.railVisibility');
    if(!raw) return def;
    var map = JSON.parse(raw);
    return id in map ? map[id] !== false : def;
  }catch(e){ return def; }
}
function saveRailVis(){
  try{
    var map = {};
    RAIL_IDS.concat(PROVIDERS.filter(function(p){ return p.custom; })
      .map(function(p){ return p.id; })).forEach(function(id){
      map[id] = !SETTINGS.railPlatforms || SETTINGS.railPlatforms[id]!==false; });
    localStorage.setItem('stack.railVisibility', JSON.stringify(map));
  }catch(e){}
}
function adapterAfterRender(){
  if(FLOAT_MODE) return; /* 悬浮窗独立子窗口：无几何让位/窗口控件注入 */
  adapterWindowChrome();
  /* 层级核查：真全屏模态（设置/新增等居中大弹窗/通讯录·代理池整页/
     命令面板）才隐藏原生 WebView。左栏面板（下载/待办/笔记/详情/
     日志）不隐藏：舞台变窄，几何同步让真页面跟随新位置/宽度。 */
  var active = !!(state.settings || state.modal || state.cmd || state.view!=='chats' || state.loadingId);
  var root = document.getElementById('stackspace-root');
  /* 真机舞台只有真 WebView 或空状态：假消息/假 composer 永不出现
     （群聊舞台是真功能，保留；预览保留假舞台）。 */
  if(root) root.classList.toggle('real-account-stage',
    !IS_PREVIEW && !(state.activeId && state.activeId.indexOf('group:')===0));
  var b = bridge();
  if(b){
    if(active !== lastOverlayActive){
      lastOverlayActive = active;
      b.setOverlayActive(active);
    }
    /* 几何只在视图/overlay/左栏宽变化时同步：每次 render 都发
       invoke 会与 snapshot 广播叠成 IPC 风暴，切换整页后一段
       时间主线程被占、滚轮像滚不动。签名不变不发。 */
    var geoSig = state.view+'|'+active+'|'+state.listW+'|'+colKind();
    if(geoSig !== lastGeoSig){
      lastGeoSig = geoSig;
      requestAnimationFrame(function(){ b.syncGeometry(); });
      setTimeout(function(){ b.syncGeometry(); }, 90);
    }
  }
  var av = document.getElementById('about-version');
  if(av && appVersion) av.textContent = 'v'+appVersion;
}


/* ---- 本轮新入口适配 ---- */
var siteAdaptersSnap = null;
function loadSiteRules(){
  invoke('get_site_adapters').then(function(snap){
    siteAdaptersSnap = snap;
    SITE_RULES = (snap.adapters||[]).map(function(a){
      return {id:a.id, site:(a.hostPatterns||[])[0]||a.name,
        rule:a.name+' · 回复完成检测', on:true, raw:a};
    });
    if(state.modal && state.modal.type==='siteRules') render();
    if(state.settings) adapterAfterRender();
  }).catch(function(){});
}
function adapterPoolAuto(pid){
  var on = !poolAutoSelect(pid);
  var realId = pid==='manual' ? MANUAL_POOL.realPoolId : pid;
  var pool = realId ? poolById(realId) : null;
  if(!pool){ toast('还没有代理池，先导入订阅或添加节点'); return; }
  savePool(pool, {autoBest:on}).then(function(snap){
    applySnapshot(snap, true);
    toast(on ? '本池自动测速选优已开启' : '本池自动测速选优已关闭');
  }).catch(function(e){ toast('保存失败：'+e); refreshSnapshot(); });
}
function groupRecord(id){
  var p = parseSpaceId(id);
  if(!p || p.kind!=='group') return null;
  return ((SNAP && SNAP.groupChats)||[]).filter(function(g){ return g.id===p.groupId; })[0] || null;
}
function saveGroupKnowledge(g, skills, sharedContext, okMsg){
  return runCmd('update_group_knowledge', {
    groupId:g.id,
    sharedContext:sharedContext != null ? sharedContext : (g.sharedContext||''),
    sharedSkills:skills,
    memberRoles:g.memberRoles||[]
  }, okMsg).catch(function(){});
}
function adapterKbToggle(fileId){
  var g = groupRecord(state.modal && state.modal.id); if(!g) return;
  if(fileId==='__ctx__'){ toast('共享上下文不能停用，可在群知识库里移除'); return; }
  var skills = (g.sharedSkills||[]).map(function(sk){
    var c = Object.assign({}, sk);
    if(sk.id===fileId) c.enabled = !(sk.enabled!==false);
    return c;
  });
  saveGroupKnowledge(g, skills, null, '知识库已更新');
}
function adapterLibDelete(fileId){
  var g = groupRecord(state.modal && state.modal.id); if(!g) return;
  if(state.modal.lib==='kb'){
    if(fileId==='__ctx__') saveGroupKnowledge(g, g.sharedSkills||[], '', '已移除共享上下文');
    else saveGroupKnowledge(g,
      (g.sharedSkills||[]).filter(function(sk){ return sk.id!==fileId; }), null, '已移除');
  } else {
    toast('群附件是消息记录，不能单独删除（清群记录在群设置）');
  }
}
function pickFiles(maxCount){
  return invoke('pick_local_attachment_files', {maxCount:maxCount||6});
}
function adapterLibAdd(){
  var g = groupRecord(state.modal && state.modal.id); if(!g) return;
  var isKb = state.modal.lib==='kb';
  pickFiles(isKb?1:6).then(function(picked){
    if(!picked || !picked.length) return;
    if(isKb){
      var f = picked[0];
      var text = f.textContent || '';
      if(!text){ toast('这个文件读不出文本，知识库只收文本类文档'); return; }
      var skills = (g.sharedSkills||[]).concat([{
        id:'', name:f.name, description:'', content:text, enabled:true}]);
      saveGroupKnowledge(g, skills, null, '已添加知识库文档「'+f.name+'」');
    } else {
      var atts = picked.map(function(f){
        return {name:f.name, mimeType:f.mimeType, dataBase64:f.dataBase64||'',
          size:f.size, localPath:f.localPath||undefined,
          extractedText:f.textContent||undefined};
      });
      runCmd('send_group_message', {groupId:g.id, content:'',
        targetMembers:null, autoChannels:null, attachments:atts},
        '附件已发到群里').catch(function(){});
    }
  }).catch(function(e){ toast('选文件失败：'+e); });
}
function adapterAttachPick(){
  var a = acc(state.activeId); if(!a) return;
  var p = parseSpaceId(a.id);
  if(p.kind!=='group'){
    toast('账号网页里直接用网页自己的附件按钮');
    return;
  }
  state.modal = null;
  pickFiles(6).then(function(picked){
    if(!picked || !picked.length){ render(); return; }
    var atts = picked.map(function(f){
      return {name:f.name, mimeType:f.mimeType, dataBase64:f.dataBase64||'',
        size:f.size, localPath:f.localPath||undefined,
        extractedText:f.textContent||undefined};
    });
    runCmd('send_group_message', {groupId:p.groupId, content:'',
      targetMembers:null, autoChannels:null, attachments:atts},
      '附件已发到群里').catch(function(){});
  }).catch(function(e){ toast('选文件失败：'+e); render(); });
}
function svgAvatarDataUrl(color, letter){
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">'
    +'<rect width="128" height="128" rx="28" fill="'+color+'"/>'
    +'<text x="64" y="82" font-size="56" font-family="sans-serif" font-weight="600" '
    +'fill="#ffffff" text-anchor="middle">'+letter+'</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
function adapterAvatarSave(){
  var m = state.modal; if(!m) return;
  var a = acc(m.id), p = parseSpaceId(m.id);
  var letter = (((document.getElementById('avatar-letter')||{}).value||'').trim()
    || m.letter || a.letter || '?').slice(0,2);
  var color = m.color || a.color || '#64748b';
  var url = svgAvatarDataUrl(color, letter);
  state.modal = null;
  if(p.kind==='group'){
    var g = groupRecord(m.id);
    runCmd('update_group_chat', {groupId:p.groupId, name:a.name,
      members:g ? g.members : [], customAvatarUrl:url}, '头像已更新').catch(function(){});
  } else if(p.kind==='account'){
    runCmd('rename_account', {providerId:p.providerId, uuid:p.uuid,
      alias:a.name, customAvatarUrl:url}, '头像已更新').catch(function(){});
  } else {
    toast('API/CLI 账号头像后端不存');
    render();
  }
}
function adapterTzPick(tz){
  var m = state.modal; if(!m) return;
  var a = acc(m.id), p = parseSpaceId(m.id);
  state.modal = null;
  if(p.kind!=='account'){ toast('只有网页账号有时区'); render(); return; }
  runCmd('rename_account', {providerId:p.providerId, uuid:p.uuid,
    alias:a.name, timezone:tz}, '时区已设为 '+tz).catch(function(){});
}
function adapterTestExt(){
  var a = acc(state.activeId); if(!a) return;
  if(a.extKind==='openai_api'){
    var rec = ((SNAP && SNAP.externalAgents)||[]).filter(function(x){ return x.id===a.uuid; })[0];
    invoke('fetch_openai_models', {baseUrl:a.email, apiKey:rec?rec.apiKey:''})
      .then(function(models){
        toast('连接正常，可用模型 '+(Array.isArray(models)?models.length:0)+' 个');
      }).catch(function(e){ toast('连接失败：'+e); });
  } else {
    toast('CLI 账号发一条消息即可测通（本地命令不在此预检）');
  }
}
function adapterSendToCurrent(text){
  var a = acc(state.activeId);
  if(!a){ toast('先打开一个会话'); return; }
  var p = parseSpaceId(a.id);
  if(!FLOAT_MODE) state.panel = null;
  state.modal = null;
  if(p.kind==='group'){
    sendChatMessage('text', text);
    toast('已发给「'+a.name+'」');
  } else if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      toast('已复制，粘贴到「'+a.name+'」网页发送');
    }).catch(function(){ toast('复制失败，手动复制'); });
    render();
  } else {
    toast('请在账号网页里发送');
    render();
  }
}
function adapterTemplateAdd(){
  var name = ((document.getElementById('template-name')||{}).value||'').trim();
  var body = ((document.getElementById('template-body')||{}).value||'').trim();
  if(!name || !body){ toast('名称和内容都要填'); return; }
  runCmd('save_prompt_template',
    {id:null, shortcut:'', title:name, content:body},
    '已添加模板「'+name+'」').catch(function(){});
}
function adapterSiteAdd(){
  var site = ((document.getElementById('site-new')||{}).value||'').trim();
  if(!site){ toast('先填站点域名'); return; }
  var overrides = [];
  try{
    var raw = siteAdaptersSnap && siteAdaptersSnap.overrideJson;
    if(raw) overrides = JSON.parse(raw);
    if(!Array.isArray(overrides)) overrides = overrides.adapters || [];
  }catch(e){ overrides = []; }
  overrides.push({id:site.replace(/[^a-z0-9]+/gi,'-'), name:site,
    hostPatterns:[site], composerSelectors:['textarea'],
    sendButtonSelectors:[], stopButtonSelectors:[],
    messageListSelectors:[], assistantMessageSelectors:[],
    newChatSelectors:[], newChatUrl:null, threadUrlPatterns:[],
    transientStatusWords:[], chatApiPatterns:[],
    preferEnterSubmit:false, asyncAgent:false});
  invoke('save_site_adapter_overrides', {rawJson:JSON.stringify(overrides)})
    .then(function(snap){
      siteAdaptersSnap = snap;
      loadSiteRules();
      toast('已添加 '+site+' 的适配规则');
    }).catch(function(e){ toast('添加失败：'+e); });
}

/* ---- 捕获层拦截：空间假动作 → 真命令（原 bind 保留 UI 逻辑） ---- */
function adapterIntercept(){
  var root = document.getElementById('stackspace-root');
  if(!root) return;
  root.addEventListener('click', function(e){
    var t = e.target;
    function hit(sel){ return t.closest ? t.closest(sel) : null; }
    function stop(){ e.preventDefault(); e.stopPropagation(); }
    var el;
    if((el = hit('[data-pool-auto]'))){ stop(); adapterPoolAuto(el.getAttribute('data-pool-auto')); return; }
    if((el = hit('[data-kb-toggle]'))){ stop(); adapterKbToggle(el.getAttribute('data-kb-toggle')); return; }
    if((el = hit('[data-lib-del]'))){ stop(); adapterLibDelete(el.getAttribute('data-lib-del')); return; }
    if(hit('#lib-add')){ stop(); adapterLibAdd(); return; }
    if(hit('#avatar-save')){ stop(); adapterAvatarSave(); return; }
    if((el = hit('[data-tz-pick]'))){ stop(); adapterTzPick(el.getAttribute('data-tz-pick')); return; }
    if((el = hit('[data-op]')) && el.getAttribute('data-op')==='test-ext'){ stop(); adapterTestExt(); return; }
    if((el = hit('[data-todo-send]'))){
      stop();
      var td = findTodo(el.getAttribute('data-todo-send'));
      if(td) adapterSendToCurrent(td.text);
      return;
    }
    if(hit('#note-send')){
      stop();
      var nt2 = findNote(state.noteId);
      if(nt2) adapterSendToCurrent((nt2.title?nt2.title+'\n':'')+nt2.body);
      return;
    }
    if((el = hit('[data-template-use]'))){
      stop();
      var tp = TEMPLATES.filter(function(x){ return x.id===el.getAttribute('data-template-use'); })[0];
      if(tp) adapterSendToCurrent(tp.body);
      return;
    }
    if((el = hit('[data-template-del]'))){
      stop();
      runCmd('delete_prompt_template', {id:el.getAttribute('data-template-del')}, '模板已删除').catch(function(){});
      return;
    }
    if(hit('#template-add')){ stop(); adapterTemplateAdd(); return; }
    if(hit('[data-site-toggle]')){
      stop(); toast('站点规则后端没有启用开关，增删在规则列表里做'); return;
    }
    if(hit('#site-add')){ stop(); adapterSiteAdd(); return; }
    if((el = hit('[data-comp]')) && el.getAttribute('data-comp')==='attach'){
      stop(); adapterAttachPick(); return;
    }
    if(hit('[data-send-file]') || hit('[data-send-image]')){
      stop(); adapterAttachPick(); return;
    }
    if((el = hit('[data-switch]')) && el.getAttribute('data-switch')==='siteAdapt'){
      setTimeout(saveLocalSettings, 0); return;
    }
    if((el = hit('[data-theme-set]'))){ adapterTheme(el.getAttribute('data-theme-set')); return; }
    if(hit('#refresh-btn')){ stop(); adapterRefresh(); return; }
    if((el = hit('[data-pin]'))){
      var pid = el.getAttribute('data-pin');
      setTimeout(function(){ adapterPinToggle(pid); }, 0);
      return;
    }
    if(hit('#settings-save')){ stop(); adapterSaveSettings(); return; }
    if(hit('#settings-cancel') || hit('#settings-close')){ adapterSettingsCancel(); return; }
    if(hit('#dl-dir-pick')){
      stop();
      invoke('pick_download_directory').then(function(dir){
        if(dir){ SETTINGS.downloadDir = dir; render(); toast('下载位置：'+dir); }
      }).catch(function(err){ toast('选择失败：'+err); });
      return;
    }
    if(hit('#dl-dir-reset')){ stop(); SETTINGS.downloadDir=''; render(); toast('已恢复默认下载位置（保存后生效）'); return; }
    if(hit('#test-notify')){
      stop();
      invoke('test_reply_notification')
        .then(function(){ toast('测试通知已发送'); })
        .catch(function(err){ toast('测试失败：'+err); });
      return;
    }
    if(hit('#feishu-test')){
      stop();
      if(!SETTINGS.feishuNotify){ toast('先打开飞书通知开关'); return; }
      var hook = (SETTINGS.feishuWebhook||'').replace(/\s+/g,'');
      if(hook.indexOf('https://open.feishu.cn/')!==0){ toast('Webhook 需为 open.feishu.cn 地址'); return; }
      invoke('test_feishu_notification', {webhook:hook})
        .then(function(r){ toast('测试成功：'+r); })
        .catch(function(err){ toast('测试失败：'+err); });
      return;
    }
    if(hit('#hub-test')){
      stop();
      if(!SETTINGS.hubUrl || !SETTINGS.hubToken){ toast('先填资源中心地址与身份令牌'); return; }
      invoke('todo_test_hub', {url:SETTINGS.hubUrl.trim(),
        token:SETTINGS.hubToken.replace(/\s+/g,'')})
        .then(function(r){ toast(String(r)); })
        .catch(function(err){ toast('连接失败：'+err); });
      return;
    }
    if(hit('#hub-save')){
      stop();
      var url = SETTINGS.hubUrl.trim(), token = SETTINGS.hubToken.replace(/\s+/g,'');
      if(url && !token || !url && token){ toast('地址与令牌要同时填写'); return; }
      cmd('todo_set_hub_config', {url:url, token:token})
        .then(function(snap){
          applySnapshot(snap, true);
          toast(url ? '已保存，待办/笔记开始同步' : '已停用资源中心同步，本地待办/笔记保留');
        })
        .catch(function(err){ toast('保存失败：'+err); });
      return;
    }
    if(hit('#diag-preview')){
      stop();
      invoke('build_diagnostic_preview').then(function(p){
        state.diagPreview = '平台 '+p.platform+' · 版本 '+p.appVersion+'\n'+
          p.osInfo+'\n日志 '+p.logLines+' 行 · '+fmtBytes(p.byteSize)+'\n'+
          (p.logsPreview||'');
        render();
      }).catch(function(err){ toast('预览失败：'+err); });
      return;
    }
    if(hit('#diag-export')){
      stop();
      invoke('export_diagnostic_bundle',
        {summary:(SETTINGS.diagSummary||'').trim() || null})
        .then(function(r){
          state.diagReportId = r.reportId || '';
          render();
          toast(r.message || '脱敏日志已导出');
        })
        .catch(function(err){ toast('导出失败：'+err); });
      return;
    }
    if(hit('#backup-export') || hit('#backup-import')){
      stop();
      state.settings = false; render();
      var b = bridge();
      if(b) b.openSync();
      else toast('备份迁移在旧弹窗里（bridge 未就绪）');
      return;
    }
    if(hit('#check-update')){
      stop();
      var btn = hit('#check-update'); btn.disabled = true; btn.textContent = '检查中…';
      invoke('check_for_updates').then(function(r){
        appVersion = r.currentVersion || appVersion;
        btn.disabled = false; btn.textContent = '检查更新';
        var av = document.getElementById('about-version');
        if(av) av.textContent = 'v'+appVersion;
        toast(r.hasUpdate ? '发现新版本 '+r.latestVersion : '已是最新版本');
      }).catch(function(err){
        btn.disabled = false; btn.textContent = '检查更新';
        toast('检查失败：'+err);
      });
      return;
    }
    /* 下载 */
    if((el = hit('[data-dl-open]'))){
      stop(); adapterRevealDownload(+el.getAttribute('data-dl-open')); return;
    }
    if(hit('#dl-folder') ||
       ((el = hit('[data-empty-act]')) && el.getAttribute('data-empty-act')==='dl-folder')){
      stop(); adapterOpenDownloadDir(); return;
    }
    if(hit('#dl-clear') || hit('[data-dl-del]')){
      setTimeout(saveDownloads, 0); return;
    }
    /* 代理池 */
    if((el = hit('[data-node-toggle]'))){
      stop(); adapterToggleNode(el.getAttribute('data-node-toggle')); return;
    }
    if((el = hit('[data-sub-del]'))){
      stop(); adapterDeleteSub(el.getAttribute('data-sub-del')); return;
    }
    if((el = hit('[data-node-del]'))){
      stop(); adapterDeleteNode(el.getAttribute('data-node-del')); return;
    }
    /* 群聊抽屉 */
    if((el = hit('[data-member-add]'))){
      stop(); adapterMemberChange(el.getAttribute('data-member-add'), true); return;
    }
    if((el = hit('[data-member-remove]'))){
      stop(); adapterMemberChange(el.getAttribute('data-member-remove'), false); return;
    }
    if((el = hit('.seg button'))){
      var seg = el.closest('.seg');
      var segId = seg ? seg.getAttribute('data-seg') : '';

      if(segId==='density' || segId==='fontSize'){
        setTimeout(function(){ saveAppearance(); saveLocalSettings(); }, 0);
      }
      return;
    }
    /* 待办/笔记 */
    if(hit('#sync-pill')){
      if(hubConfigured()){ stop(); adapterSyncNow(); }
      return;
    }
    if(hit('#note-new') || hit('#note-new-empty')){
      stop();
      cmd('upsert_note', {title:'', content:'', tags:[], pinned:false,
        bookId:noteBookCurrent})
        .then(function(snap){
          applySnapshot(snap, true);
          var notes = (snap.notes||[]).filter(function(n){
            return !n.bookId || n.bookId===noteBookCurrent; });
          notes.sort(function(x,y){ return y.updatedAtMs-x.updatedAtMs; });
          if(notes[0]){
            state.noteId = notes[0].id;
            state.noteShowTrash = false; state.notePreview = false;
            noteHistArmed = false;
            render();
            var ti = document.getElementById('note-title');
            if(ti) ti.focus();
          }
        })
        .catch(function(err){ toast('新建失败：'+err); });
      return;
    }
    if((el = hit('[data-op]')) && el.getAttribute('data-op')==='relogin'){
      stop();
      if(state.activeId){ openChat(state.activeId); toast('在账号网页里重新登录'); }
      return;
    }
    /* 弹窗动作 */
    if(hit('#acc-save')){ stop(); adapterAccSave(); return; }
    if(hit('#cookie-copy')){
      stop();
      var p1 = parseSpaceId(state.modal && state.modal.id);
      if(p1) invoke('copy_account_cookie',
        {providerId:p1.providerId, uuid:p1.uuid})
        .then(function(){ toast('Cookie 已复制'); })
        .catch(function(err){ toast('复制失败：'+err); });
      return;
    }
    if(hit('#cookie-import')){
      stop();
      var cel = document.getElementById('acc-cookie');
      if(navigator.clipboard && navigator.clipboard.readText){
        navigator.clipboard.readText().then(function(v){
          if(cel) cel.value = v || '';
          if(state.modal) state.modal.cookieVal = cel ? cel.value : '';
          toast('已从剪贴板导入，点保存生效');
        }).catch(function(){ toast('剪贴板读取失败，手动粘贴'); });
      } else toast('手动粘贴 Cookie 后点保存');
      return;
    }
    if(hit('#cookie-clear')){
      stop();
      var p2 = parseSpaceId(state.modal && state.modal.id);
      var a2 = acc(state.modal && state.modal.id);
      confirmModal('清除登录态',
        '清除后「'+(a2?a2.name:'')+'」需要重新登录，会话记录保留。','清除',true,
        function(){
          state.modal = null;
          if(p2) runCmd('clear_account_data',
            {providerId:p2.providerId, uuid:p2.uuid}, '已清除登录态')
            .catch(function(){});
        });
      return;
    }
    if(hit('#new-create')){ stop(); adapterNewAccount(); return; }
    if(hit('#group-create')){ stop(); adapterNewGroup(); return; }
    if(hit('#node-save')){ stop(); adapterNodeSave(); return; }
    if(hit('#login-go')){
      stop();
      var lid = state.modal && state.modal.id;
      state.modal = null;
      if(lid){ openChat(lid); toast('在账号网页里重新登录'); }
      return;
    }
    if(hit('#imp-sample') && !IS_PREVIEW){
      stop(); toast('示例订阅已移除，粘贴真订阅链接'); return;
    }
    /* 左栏平台显隐：本地持久化（空间 rail-toggle 行），关掉当前筛选平台回全部 */
    if(hit('[data-rail-toggle]') || hit('[data-rail-row]')){
      setTimeout(function(){ saveRailVis(); }, 0);
      return;
    }
    /* 外观即时生效持久化 */
    if((el = hit('[data-switch]')) &&
       ['reduceMotion','perfMode'].indexOf(el.getAttribute('data-switch'))>=0){
      setTimeout(saveAppearance, 0); return;
    }
  }, true);
  root.addEventListener('input', function(e){
    var t = e.target;
    if(t.getAttribute && t.getAttribute('data-set-range')==='glassBlur')
      setTimeout(saveAppearance, 0);
    if(t.getAttribute && t.getAttribute('data-set-range')==='uiZoom'){
      clearTimeout(root.__zoomTimer);
      root.__zoomTimer = setTimeout(adapterUiZoom, 400);
    }
  }, true);
  root.addEventListener('change', function(e){
    var t = e.target;
    if(t.id==='sound-file' && t.files && t.files[0]){
      var f = t.files[0];
      if(f.size > 2*1024*1024){ toast('自定义音效需 2MB 以内'); return; }
      var reader = new FileReader();
      reader.onload = function(){
        customSoundDataUrl = String(reader.result||'');
        customSoundDirty = true;
      };
      reader.readAsDataURL(f);
    }
    if(t.id==='backup-file'){
      e.preventDefault(); e.stopPropagation();
    }
  }, true);
  document.addEventListener('pointerdown', function(){ idleSince = Date.now(); }, true);
  document.addEventListener('keydown', function(e){
    idleSince = Date.now();
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='r'){
      var a = acc(state.activeId);
      if(a && a.kind==='account') adapterRefresh();
    }
  }, true);
}

/* ---- 初始化：清假数据、接 snapshot/事件 ---- */
function initAdapter(){
  applyPlatformPrefs();
  ACCOUNTS = []; CHATS = {}; NODES = []; SUBS = [];
  TODOS = []; TRASH_TODOS = []; NOTES = []; TRASH_NOTES = [];
  TODO_BOOKS = []; NOTE_BOOKS = []; TEMPLATES = []; SITE_RULES = [];
  DOWNLOADS = loadDownloads();
  state.openIds = []; state.generating = {}; state.working = {}; state.statusTexts = {}; state.activeId = null;
  state.drafts = {};
  SETTINGS.hubUrl = ''; SETTINGS.hubToken = '';
  var themeMode = 'light';
  try{
    var saved = localStorage.getItem('maam_theme_mode');
    if(saved==='dark') themeMode = 'dark';
    else if(saved==='system') themeMode = 'auto';
  }catch(e){}
  state.themeMode = themeMode;
  state.theme = themeMode==='auto'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : themeMode;
  if(FLOAT_KIND==='notes'){ state.panel = 'todo'; state.panelTab = 'todo'; }
  else if(FLOAT_KIND==='downloads') state.panel = 'dl';
  else if(FLOAT_KIND==='command') state.cmd = true;
  else if(FLOAT_KIND==='drawer') state.drawer = true;
  else if(FLOAT_KIND==='logs'){ state.panel = 'logs'; loadLogs(); }
  adapterIntercept();
  render();
  refreshSnapshot();
  if(FLOAT_MODE){
    onStackFloatFocus(function(ev){
      if(!ev || ev.kind!==FLOAT_KIND) return;
      if(FLOAT_KIND==='drawer' && ev.target){
        drawerTargetId = ev.target; state.activeId = ev.target;
      }
      if(FLOAT_KIND==='logs') loadLogs();
      refreshSnapshot().then(function(){ render(); });
    }).catch(function(){});
    /* 主窗再次点待办入口：后端 emit focus，跟随当前会话本并聚焦输入框。
       会话切换本身走 manager-state-changed 广播，applySnapshot 跟随换本。 */
    onNotesFloatFocus(function(){
      refreshSnapshot().then(function(){
        if(state.panelTab==='todo'){
          var inp = spaceById('todo-input'); if(inp) inp.focus();
        }
      });
    }).catch(function(){});
  }
  if(!FLOAT_MODE){
    onStackFloatClosed(function(ev){
      if(ev && ev.kind==='downloads') markDlAutoClosed();
    }).catch(function(){});
    onStackFloatOpenFailed(function(msg){ toast(msg); }).catch(function(){});
  }
  onSnapshotChanged(function(snap){ applySnapshot(snap); }).catch(function(){});
  onDownloadEvent(adapterDownloadEvent).catch(function(){});
  if(!FLOAT_MODE) loadSiteRules();
  if(!FLOAT_MODE) invoke('check_for_updates').then(function(r){
    if(r && r.currentVersion) appVersion = r.currentVersion;
  }).catch(function(){});
  window.addEventListener('resize', adapterAfterRender);
}
}
