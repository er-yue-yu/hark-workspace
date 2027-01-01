// 空间版前端入口：挂载空间原样壳（stage-wrap/window/app）+ 样式，
// initStackSpace 接适配层。#app/#window 改名防与旧壳重名。
import "./style.css";
import "./bridge.css";
import { initStackSpace } from "./app";

let mounted = false;

export function mountStackSpace(): void {
  if (mounted) return;
  mounted = true;
  const root = document.createElement("div");
  root.id = "stackspace-root";
  root.innerHTML =
    '<div class="stage-wrap"><div class="window" id="stackspace-window">' +
    '<div class="app" id="stackspace-app" data-theme="light"></div></div></div>';
  document.body.appendChild(root);
  document.body.classList.add("stackspace-active");
  initStackSpace();
}

export type StackFloatKind = "notes" | "downloads" | "drawer" | "command" | "logs";

/** 原生悬浮窗（?float=notes|downloads|drawer|command|logs 独立子窗口）：
 *  只挂对应空间版面板，根节点进 #app（预览模拟窗框内），
 *  真机 #app 即悬浮窗全窗，会话界面不让位变窄。 */
export function mountStackSpaceFloat(kind: StackFloatKind = "notes"): void {
  if (mounted) return;
  mounted = true;
  const root = document.createElement("div");
  root.id = "stackspace-root";
  root.className = `float-mode float-${kind}`;
  root.innerHTML =
    '<div class="stage-wrap"><div class="window" id="stackspace-window">' +
    '<div class="app" id="stackspace-app" data-theme="light"></div></div></div>';
  (document.getElementById("app") ?? document.body).appendChild(root);
  document.body.classList.add("stackspace-active", "stackspace-float", `stackspace-float-${kind}`);
  initStackSpace();
}
