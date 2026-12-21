import { render } from "./render.js";
import type { RenderOptions } from "./types.js";

export { createRenderer, render } from "./render.js";
export { createMarkdownStreamer } from "./stream.js";
export { themes } from "./theme.js";
export type { RenderOptions, Theme, ThemeName } from "./types.js";

export function strip(markdown: string, options: RenderOptions = {}) {
  return render(markdown, { ...options, color: false, hyperlinks: false });
}
