import MarkdownIt from "markdown-it";

/**
 * Note preview Markdown -> HTML, ported from MSG's MarkdownHtml.kt
 * (~/workspace/msg-app/ntfy-android/.../util/MarkdownHtml.kt):
 * a real CommonMark parser (there: commonmark-java; here its JS
 * counterpart markdown-it) with GFM tables + strikethrough + autolink,
 * raw HTML in the source escaped (MSG: escapeHtml(true) + JS-disabled
 * WebView; here: html:false), rendered as plain semantic HTML styled
 * by the .note-preview-box CSS that mirrors MSG's document stylesheet.
 * Note content can be AI-written, so it is untrusted: no raw HTML,
 * markdown-it's link validation drops javascript:/vbscript:/file: URLs.
 */
const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

// MSG opens links outside the sheet; do the same, safely.
const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet("target", "_blank");
  tokens[idx].attrSet("rel", "noopener noreferrer");
  return defaultLinkOpen(tokens, idx, options, env, self);
};

// Remote images (MSG allows them too) load lazily without a referrer.
const defaultImage =
  md.renderer.rules.image ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet("loading", "lazy");
  tokens[idx].attrSet("referrerpolicy", "no-referrer");
  return defaultImage(tokens, idx, options, env, self);
};

// GFM 任务清单 - [ ] / - [x]：markdown-it 不解析，core rule 把列表项
// 开头的 [ ]/[x] 文本换成圆形勾选框（空间版预览同款），其余文本不动。
md.core.ruler.after("inline", "task_list", (state) => {
  for (const token of state.tokens) {
    if (token.type !== "inline" || !token.children?.length) continue;
    const first = token.children[0];
    if (first.type !== "text") continue;
    const match = /^\[( |x|X)\]\s+/.exec(first.content);
    if (!match) continue;
    const checked = match[1].toLowerCase() === "x";
    const box = new state.Token("html_inline", "", 0);
    box.content = `<span class="md-task-check${checked ? " is-checked" : ""}" aria-hidden="true"></span>`;
    first.content = first.content.slice(match[0].length);
    token.children.unshift(box);
  }
  return true;
});

export function renderNoteMarkdownHtml(markdown: string): string {
  return md.render(markdown);
}
