import type {
  Blockquote,
  Code,
  Heading,
  Link,
  List,
  ListItem,
  Paragraph,
  Definition,
  BlockNode,
  InlineNode,
  Table,
} from "./ast.js";
import ansiRegex from "ansi-regex";
import sliceAnsi from "slice-ansi";
import stringWidth from "string-width";
import stripAnsi from "strip-ansi";
import { createSupportsHyperlinks } from "supports-hyperlinks";
import { parse } from "./parser.js";
import type { Styler } from "./theme.js";
import { createStyler, themes } from "./theme.js";
import type { RenderOptions, Theme } from "./types.js";
import { visibleWidth, wrapText } from "./wrap.js";

type ResolvedOptions = Required<Omit<RenderOptions, "theme" | "width" | "highlighter">> & {
  theme: Theme;
  width: number | undefined;
  highlighter: RenderOptions["highlighter"];
};

type RenderContext = {
  options: ResolvedOptions;
  style: Styler;
};

function dedent(markdown: string): string {
  const lines = markdown.split("\n");
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (line.trim() === "") continue;
    const indent = line.match(/^[ \t]*/)?.[0].length ?? 0;
    if (indent < minIndent) minIndent = indent;
  }
  if (!Number.isFinite(minIndent) || minIndent === 0) return markdown;
  return lines.map((l) => l.slice(Math.min(minIndent, l.length))).join("\n");
}

function resolveOptions(options: RenderOptions): ResolvedOptions {
  const wrap = options.wrap ?? true;
  const color = options.color ?? Boolean(process.stdout.isTTY);
  const base = themes.default;
  const theme =
    typeof options.theme === "object" && options.theme
      ? options.theme
      : (themes[options.theme || "default"] ?? base);
  return {
    wrap,
    width: options.width ?? (wrap ? process.stdout.columns || 80 : undefined),
    color,
    hyperlinks: color && (options.hyperlinks ?? createSupportsHyperlinks(process.stdout)),
    theme: {
      ...base,
      ...theme,
      inlineCode: theme.inlineCode ?? theme.code ?? base.inlineCode ?? base.code ?? {},
      blockCode: theme.blockCode ?? theme.code ?? base.blockCode ?? base.code ?? {},
    },
    highlighter: options.highlighter,
    listIndent: options.listIndent ?? 2,
    quotePrefix: options.quotePrefix ?? "│ ",
    tableBorder: options.tableBorder ?? "unicode",
    tablePadding: options.tablePadding ?? 1,
    tableDense: options.tableDense ?? false,
    tableTruncate: options.tableTruncate ?? true,
    tableEllipsis: options.tableEllipsis ?? "…",
    codeBox: options.codeBox ?? true,
    codeGutter: options.codeGutter ?? false,
    codeWrap: options.codeWrap ?? true,
  };
}

function extractText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      if ("value" in node) return node.value;
      return "children" in node ? extractText(node.children) : "";
    })
    .join("");
}

// An indented continuation of a reference title can be parsed as a code block.
function normalizeNodes(nodes: BlockNode[]): BlockNode[] {
  const normalized: BlockNode[] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node?.type === "paragraph" && node.children.length >= 1) {
      const text = extractText(node.children);
      const defMatch = text.match(/^\[(\d+|\w+)]:\s+\S.*"\s*$/);
      const next = nodes[i + 1];
      if (defMatch && next?.type === "code" && !next.lang) {
        const continuation = next.value
          .replace(/^[ \t>]+/gm, " ")
          .replace(/\s+/g, " ")
          .trim();
        const merged = `${text.replace(/\s+"$/, '"')} ${
          continuation ? continuation.replace(/^"+|"+$/g, "").trim() : ""
        }`.trim();
        normalized.push({
          type: "paragraph",
          children: [{ type: "text", value: merged }],
        });
        i += 1; // skip the consumed code block
        continue;
      }
    }

    // As a fallback, rewrite indented code blocks that look like lone definitions.
    if (node?.type === "code" && !node.lang) {
      const stripped = node.value.replace(/^[ \t>]+/gm, "").trim();
      if (/^\[(\d+|\w+)]:\s+\S+/.test(stripped)) {
        normalized.push({
          type: "paragraph",
          children: [{ type: "text", value: stripped }],
        });
        continue;
      }
    }

    if (node) normalized.push(node);
  }

  return mergeAdjacentCodeBlocks(normalized).map(tagDiffBlock);
}

function flattenCodeList(list: List): Code | null {
  const codes: Code[] = [];
  for (const item of list.children) {
    const [child] = item.children;
    if (item.children.length !== 1 || child?.type !== "code") return null;
    codes.push(child);
  }
  const first = codes[0];
  if (!first) return null;
  const lang = codes.every((code) => code.lang === first.lang) ? first.lang : undefined;
  return { type: "code", lang, value: codes.map((code) => code.value).join("\n") };
}

function mergeAdjacentCodeBlocks(nodes: BlockNode[]): BlockNode[] {
  const out: BlockNode[] = [];
  for (const node of nodes) {
    const block = node.type === "list" ? (flattenCodeList(node) ?? node) : node;
    const previous = out.at(-1);
    if (block.type === "code" && previous?.type === "code" && previous.lang === block.lang) {
      previous.value += `\n${block.value}`;
    } else {
      out.push(block);
    }
  }
  return out;
}

function looksLikeDiff(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim());
  if (
    lines.some(
      (l) =>
        l.startsWith("diff --git") ||
        l.startsWith("--- a/") ||
        l.startsWith("+++ b/") ||
        l.startsWith("@@ "),
    )
  )
    return true;
  const nonEmpty = lines.filter((l) => l !== "");
  if (nonEmpty.length < 3) return false;
  const markers = nonEmpty.filter((l) => /^[+\-@]/.test(l)).length;
  return markers >= Math.max(3, Math.ceil(nonEmpty.length * 0.6));
}

function tagDiffBlock(node: BlockNode): BlockNode {
  if (node.type === "code" && !node.lang && looksLikeDiff(node.value)) {
    return { ...node, lang: "diff" };
  }
  return node;
}

const HR_WIDTH = 40;
const MAX_COL = 40;
const TABLE_BOX = {
  unicode: {
    topLeft: "┌",
    topRight: "┐",
    bottomLeft: "└",
    bottomRight: "┘",
    hSep: "─",
    vSep: "│",
    tSep: "┬",
    mSep: "┼",
    bSep: "┴",
    mLeft: "├",
    mRight: "┤",
  },
  ascii: {
    topLeft: "+",
    topRight: "+",
    bottomLeft: "+",
    bottomRight: "+",
    hSep: "-",
    vSep: "|",
    tSep: "+",
    mSep: "+",
    bSep: "+",
    mLeft: "+",
    mRight: "+",
  },
};

/**
 * Render Markdown input to an ANSI string.
 */
export function render(markdown: string, userOptions: RenderOptions = {}): string {
  const options = resolveOptions(userOptions);
  const style = createStyler({ color: options.color });
  const nodes = normalizeNodes(parse(dedent(markdown)));
  const ctx: RenderContext = { options, style };
  const body = renderChildren(nodes, ctx).join("");
  return options.color ? body : stripAnsi(body);
}

/**
 * Create a reusable renderer with fixed options.
 */
export function createRenderer(options?: RenderOptions) {
  return (md: string) => render(md, options);
}

function renderChildren(children: BlockNode[], ctx: RenderContext): string[] {
  const out: string[][] = [];
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i];
    if (!node) continue;
    // Heuristic: some sources emit a standalone "[lang]" line before a fenced block.
    if (
      node.type === "paragraph" &&
      node.children.length === 1 &&
      node.children[0]?.type === "text"
    ) {
      const langMatch = node.children[0]?.value.trim().match(/^\[([^\]]+)]$/);
      const next = children[i + 1];
      if (langMatch && next && next.type === "code" && !next.lang) {
        i += 1;
        out.push(renderCodeBlock({ ...next, lang: langMatch[1] }, ctx));
        continue;
      }
    }
    out.push(renderNode(node, ctx));
  }
  return out.flat();
}

function renderNode(node: BlockNode, ctx: RenderContext): string[] {
  switch (node.type) {
    case "paragraph":
      return renderParagraph(node, ctx);
    case "heading":
      return renderHeading(node, ctx);
    case "thematicBreak":
      return renderHr(ctx);
    case "blockquote":
      return renderBlockquote(node, ctx);
    case "list":
      return renderList(node, ctx);
    case "code":
      return renderCodeBlock(node, ctx);
    case "table":
      return renderTable(node, ctx);
    case "definition":
      return renderDefinition(node);
  }
}

function renderParagraph(node: Paragraph, ctx: RenderContext): string[] {
  const text = normalizeParagraphInlineText(renderInline(node.children, ctx));
  const rawLines = text.split("\n");
  const normalized: string[] = [];
  let inDefinitions = false;
  for (const line of rawLines) {
    if (definitionPattern.test(line)) {
      if (normalized.length > 0 && normalized.at(-1) !== "") normalized.push("");
      inDefinitions = true;
      normalized.push(line);
      continue;
    }
    if (inDefinitions && line.trim() === "") {
      // skip extra blank lines inside the definitions block
      continue;
    }
    inDefinitions = false;
    normalized.push(line);
  }
  const lines = wrapText(
    normalized.join("\n"),
    Math.max(1, ctx.options.width ?? 80),
    ctx.options.wrap,
  );
  return lines.map((l) => `${l}\n`);
}

function renderHeading(node: Heading, ctx: RenderContext): string[] {
  const text = renderInline(node.children, ctx);
  const styled = ctx.style(text, ctx.options.theme.heading);
  const lines = wrapText(styled, Math.max(1, ctx.options.width ?? 80), ctx.options.wrap);
  return [`\n${lines.join("\n")}\n`];
}

function renderHr(ctx: RenderContext): string[] {
  const width = ctx.options.wrap ? Math.min(ctx.options.width ?? HR_WIDTH, HR_WIDTH) : HR_WIDTH;
  const line = "—".repeat(width);
  return [`${ctx.style(line, ctx.options.theme.hr)}\n`];
}

function renderBlockquote(node: Blockquote, ctx: RenderContext): string[] {
  // Children render at the width left beside the prefix and are not wrapped
  // again, so code boxes, lists, and nested quotes keep their own layout.
  const prefix = ctx.style(ctx.options.quotePrefix, ctx.options.theme.quote);
  const { width } = ctx.options;
  const childWidth = width === undefined ? undefined : Math.max(1, width - visibleWidth(prefix));
  const childCtx: RenderContext = { ...ctx, options: { ...ctx.options, width: childWidth } };
  const inner = renderChildren(node.children, childCtx).join("").trimEnd().split("\n");
  return inner.map((l) => `${prefix}${l}\n`);
}

function renderList(node: List, ctx: RenderContext): string[] {
  return node.children.flatMap((item, index) => {
    const marker = node.ordered ? `${node.start + index}.` : "-";
    return renderListItem(item, ctx, !node.spread, marker);
  });
}

function renderListItem(
  node: ListItem,
  ctx: RenderContext,
  tight: boolean,
  marker: string,
): string[] {
  const label = node.checked === null ? marker : node.checked ? "[x]" : "[ ]";
  const bullet = `${ctx.style(label, ctx.options.theme.listMarker)} `;
  const indent = " ".repeat(ctx.options.listIndent);

  // Children render from column 0 at the width left beside the bullet, so nested
  // lists and code keep their own indentation when this item prefixes them.
  const { width } = ctx.options;
  const childWidth =
    width === undefined
      ? undefined
      : Math.max(1, width - Math.max(indent.length, visibleWidth(bullet)));
  const childCtx: RenderContext = { ...ctx, options: { ...ctx.options, width: childWidth } };
  const content = renderChildren(node.children, childCtx).join("").trimEnd().split("\n");

  // Drop leading blank lines so bullets prefix real content (e.g., headings in lists)
  while (content.length && (content[0]?.trim() ?? "") === "") {
    content.shift();
  }

  const lines = content.map((line: string, i: number) => (i === 0 ? bullet : indent) + line);
  if (!tight) lines.push("");
  return lines.map((l) => `${l}\n`);
}

function renderDefinition(node: Definition): string[] {
  const title = node.title ? ` "${node.title}"` : "";
  const line = `[${node.identifier}]: ${node.url}${title}`;
  // Insert a leading blank line to visually separate footers from body.
  return [`\n${line}\n`];
}

function renderCodeBlock(node: Code, ctx: RenderContext): string[] {
  const theme = ctx.options.theme.blockCode || ctx.options.theme.inlineCode;
  const lines = node.value.split("\n");
  const isDiff = node.lang === "diff";
  const gutterWidth = ctx.options.codeGutter ? String(lines.length).length + 2 : 0;
  const shouldWrap = isDiff ? false : ctx.options.codeWrap;
  const useBox = ctx.options.codeBox && lines.length > 1;
  const boxPadding = useBox ? 4 : 0;
  const wrapLimit =
    shouldWrap && ctx.options.wrap && ctx.options.width
      ? Math.max(1, ctx.options.width - boxPadding - gutterWidth)
      : undefined; // undefined => no hard wrap limit
  const contentLines = lines.flatMap((line: string, idx: number) => {
    const segments = wrapLimit !== undefined ? wrapCodeLine(line, wrapLimit) : [line];
    return segments.map((segment: string, segIdx: number) => {
      const highlighted =
        ctx.options.highlighter?.(segment, node.lang) ?? ctx.style(segment, theme);
      if (!ctx.options.codeGutter) return highlighted;
      const num =
        segIdx === 0 ? String(idx + 1).padStart(gutterWidth - 2, " ") : " ".repeat(gutterWidth - 1);
      return `${ctx.style(num, { dim: true })} ${highlighted}`;
    });
  });

  if (!useBox) {
    return [`${contentLines.join("\n")}\n\n`];
  }

  let maxLine = 0;
  for (const line of contentLines) {
    const width = visibleWidth(line);
    if (width > maxLine) maxLine = width;
  }
  const wrapTarget =
    ctx.options.codeWrap && ctx.options.width
      ? Math.min(maxLine, Math.max(1, ctx.options.width - 4))
      : maxLine;
  const labelRaw = node.lang ? `[${node.lang}]` : "";
  const labelStyled = labelRaw ? ctx.style(labelRaw, { dim: true }) : "";
  const innerWidth = Math.max(wrapTarget, labelRaw.length);
  const topPadding = Math.max(0, innerWidth - labelRaw.length + 1);
  const topRaw =
    labelRaw.length > 0
      ? `┌ ${labelStyled}${"─".repeat(topPadding)}┐`
      : `┌ ${"─".repeat(innerWidth)} ┐`;
  const bottomRaw = `└${"─".repeat(innerWidth + 2)}┘`;
  const top = ctx.style(topRaw, { dim: true });
  const bottom = ctx.style(bottomRaw, { dim: true });

  const boxLines = contentLines.map((ln: string) => {
    const pad = Math.max(0, innerWidth - visibleWidth(ln));
    const left = ctx.style("│ ", { dim: true });
    const right = ctx.style(" │", { dim: true });
    return `${left}${ln}${" ".repeat(pad)}${right}`;
  });

  return [`${top}\n${boxLines.join("\n")}\n${bottom}\n\n`];
}

function renderInline(children: Paragraph["children"], ctx: RenderContext): string {
  let out = "";
  for (const node of children) {
    switch (node.type) {
      case "text":
        out += node.value;
        break;
      case "emphasis":
        out += ctx.style(renderInline(node.children, ctx), ctx.options.theme.emph);
        break;
      case "strong":
        out += ctx.style(renderInline(node.children, ctx), ctx.options.theme.strong);
        break;
      case "delete":
        out += ctx.style(renderInline(node.children, ctx), { strike: true });
        break;
      case "inlineCode": {
        const codeTheme = ctx.options.theme.inlineCode || ctx.options.theme.blockCode;
        const content = ctx.style(node.value, codeTheme);
        out += content;
        break;
      }
      case "link":
        out += renderLink(node, ctx);
        break;
      case "break":
        out += HARD_BREAK;
        break;
      case "html":
        out += node.value;
        break;
    }
  }
  return out;
}

const HARD_BREAK = "\u000B";
const paragraphBreak = new RegExp(`(\\n|${HARD_BREAK})`);

const definitionPattern = /^\[[^\]]+]:\s+\S/;

function normalizeParagraphInlineText(text: string): string {
  if (!text.includes("\n") && !text.includes(HARD_BREAK)) return text;
  const segments = text.split(paragraphBreak);
  let out = segments[0] ?? "";
  for (let i = 1; i < segments.length; i += 2) {
    const right = segments[i + 1] ?? "";
    if (segments[i] === HARD_BREAK) {
      out += "\n" + right;
      continue;
    }
    const left = segments[i - 1] ?? "";
    const keepNewline =
      !left ||
      !right ||
      definitionPattern.test(left.trimStart()) ||
      definitionPattern.test(right.trimStart());
    out += (keepNewline ? "\n" : " ") + right.trimStart();
  }
  return out;
}

function renderLink(node: Link, ctx: RenderContext): string {
  const label = renderInline(node.children, ctx) || node.url;
  const url = node.url || "";
  if (url.startsWith("mailto:")) {
    // Treat mailto autolinks as plain text to avoid unwanted styling in tables.
    return label;
  }
  if (ctx.options.hyperlinks && url) {
    return `\u001B]8;;${url}\u0007${label}\u001B]8;;\u0007`;
  }
  if (url && label !== url) {
    return ctx.style(label, ctx.options.theme.link) + ctx.style(` (${url})`, { dim: true });
  }
  return ctx.style(label, ctx.options.theme.link);
}

function renderTable(node: Table, ctx: RenderContext): string[] {
  const cells = node.rows.map((row) => row.map((cell) => renderInline(cell, ctx)));
  const header = cells[0];
  if (!header) return [];
  let colCount = 0;
  for (const row of cells) {
    if (row.length > colCount) colCount = row.length;
  }
  const widths: number[] = Array.from({ length: colCount }, () => 1);
  const aligns = node.align;
  const pad = ctx.options.tablePadding;
  const padStr = " ".repeat(Math.max(0, pad));
  const minContent = Math.max(1, ctx.options.tableEllipsis.length + 1);
  // ensure we always have room for at least one visible char + ellipsis + padding
  const minColWidth = Math.max(1, pad * 2 + minContent);

  cells.forEach((row: string[]) => {
    row.forEach((cell: string, idx: number) => {
      const padded = `${padStr}${cell}${padStr}`;
      // Cap each column to MAX_COL but keep at least 1
      widths[idx] = Math.max(widths[idx] ?? 1, Math.min(MAX_COL, visibleWidth(padded)));
    });
  });

  const totalWidth = widths.reduce((a, b) => a + b, 0) + 3 * colCount + 1;
  if (ctx.options.wrap && ctx.options.width && totalWidth > ctx.options.width) {
    // Shrink widest columns until the table fits; allow overflow if already at minima
    let over = totalWidth - ctx.options.width;
    while (over > 0) {
      let widestIndex = 0;
      for (let index = 1; index < widths.length; index += 1) {
        if ((widths[index] ?? 0) > (widths[widestIndex] ?? 0)) widestIndex = index;
      }
      if ((widths[widestIndex] ?? minColWidth) <= minColWidth) break;
      widths[widestIndex] = (widths[widestIndex] ?? minColWidth) - 1;
      over -= 1;
    }
  }
  for (let i = 0; i < widths.length; i += 1) {
    if ((widths[i] ?? minColWidth) < minColWidth) widths[i] = minColWidth;
  }

  const renderRow = (row: string[], isHeader = false) => {
    const linesPerCol: string[][] = row.map((cell: string, idx: number) => {
      const width = widths[idx] ?? minColWidth;
      const target = Math.max(minContent, width - pad * 2);
      const content = ctx.options.tableTruncate
        ? truncateCell(cell, target, ctx.options.tableEllipsis)
        : cell;
      const wrapped = wrapText(content, target, ctx.options.wrap);
      return wrapped.map((l) => {
        const aligned = padCell(l, target, aligns[idx] ?? "left");
        const padded = `${padStr}${aligned}${padStr}`;
        return padCell(padded, width, "left");
      });
    });
    // Row height = tallest wrapped cell; pad shorter columns.
    let height = 0;
    for (const col of linesPerCol) {
      if (col.length > height) height = col.length;
    }
    const out: string[][] = [];
    for (let i = 0; i < height; i += 1) {
      const parts = linesPerCol.map((col: string[], idx: number) => {
        const content = col[i] ?? padCell("", widths[idx] ?? minColWidth, aligns[idx] ?? "left");
        return isHeader
          ? ctx.style(content, ctx.options.theme.tableHeader)
          : ctx.style(content, ctx.options.theme.tableCell);
      });
      out.push(parts);
    }
    return out;
  };

  const headerRows = renderRow(header, true);
  const bodyRows = cells.slice(1).flatMap((row) => renderRow(row));

  if (ctx.options.tableBorder === "none") {
    const lines = [...headerRows, ...bodyRows].map((row) => row.join(" | ")).join("\n");
    return [`${lines}\n\n`];
  }

  const box = TABLE_BOX[ctx.options.tableBorder] || TABLE_BOX.unicode;
  const hLine = (sepMid: string, sepLeft: string, sepRight: string) =>
    `${sepLeft}${widths.map((w) => box.hSep.repeat(w)).join(sepMid)}${sepRight}\n`;

  const top = hLine(box.tSep, box.topLeft, box.topRight);
  const mid = hLine(box.mSep, box.mLeft, box.mRight);
  const bottom = hLine(box.bSep, box.bottomLeft, box.bottomRight);

  const renderFlat = (rowsArr: string[][]) =>
    rowsArr.map((r) => `${box.vSep}${r.join(box.vSep)}${box.vSep}\n`).join("");

  const dense = ctx.options.tableDense;
  const out = [top, renderFlat(headerRows), dense ? "" : mid, renderFlat(bodyRows), bottom, "\n"];
  return out;
}

function truncateCell(text: string, width: number, ellipsis: string): string {
  if (stringWidth(text) <= width) return text;
  const ellipsisWidth = stringWidth(ellipsis);
  if (width <= ellipsisWidth) return sliceCellContent(ellipsis, width);
  return `${sliceCellContent(text, width - ellipsisWidth)}${ellipsis}`;
}

function sliceCellContent(text: string, width: number): string {
  let end = Math.max(0, width);
  let sliced = sliceAnsi(text, 0, end);
  // slice-ansi owns ANSI/OSC/grapheme boundaries; clamp with Markdansi's width metric.
  while (end > 0 && stringWidth(sliced) > width) {
    end -= 1;
    sliced = sliceAnsi(text, 0, end);
  }
  return sliced;
}

let codeGraphemes: Intl.Segmenter | undefined;

function appendCodeSpan(tokens: string[], text: string): void {
  // Printable ASCII needs no ICU data, including on small-ICU Node builds.
  if (/^[\x20-\x7e]*$/.test(text)) {
    for (const char of text) tokens.push(char);
    return;
  }
  codeGraphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment } of codeGraphemes.segment(text)) tokens.push(segment);
}

function codeTokens(text: string): string[] {
  const controls: { at: number; text: string }[] = [];
  let visible = "";
  let last = 0;
  for (const match of text.matchAll(ansiRegex())) {
    const index = match.index;
    visible += text.slice(last, index);
    controls.push({ at: visible.length, text: match[0] });
    last = index + match[0].length;
  }
  visible += text.slice(last);
  const graphemes: string[] = [];
  appendCodeSpan(graphemes, visible);
  if (controls.length === 0) return graphemes;

  const tokens: string[] = [];
  let offset = 0;
  let controlIndex = 0;
  for (const grapheme of graphemes) {
    const end = offset + grapheme.length;
    let cursor = offset;
    let raw = "";
    let control = controls[controlIndex];
    while (control && control.at < end) {
      raw += visible.slice(cursor, control.at) + control.text;
      cursor = control.at;
      controlIndex += 1;
      control = controls[controlIndex];
    }
    tokens.push(raw + visible.slice(cursor, end));
    offset = end;
  }
  const trailing = controls
    .slice(controlIndex)
    .map((control) => control.text)
    .join("");
  if (trailing) tokens.push(trailing);
  return tokens;
}

function wrapCodeLine(text: string, width: number): string[] {
  // Hard-wrap code on grapheme clusters so a flag emoji is not split.
  // ANSI controls are one token and add no visible width.
  if (width <= 0) return [text];
  const parts: string[] = [];
  let current = "";
  let currentWidth = 0;
  for (const segment of codeTokens(text)) {
    const segmentWidth = visibleWidth(segment);
    if (current !== "" && segmentWidth > 0 && currentWidth + segmentWidth > width) {
      parts.push(current);
      current = segment;
      currentWidth = segmentWidth;
      continue;
    }
    current += segment;
    currentWidth += segmentWidth;
  }
  if (current !== "") parts.push(current);
  return parts.length ? parts : [""];
}

function padCell(
  text: string,
  width: number,
  align: "left" | "right" | "center" | null | undefined = "left",
): string {
  const pad = width - visibleWidth(text);
  if (pad <= 0) return text;
  if (align === "right") return `${" ".repeat(pad)}${text}`;
  if (align === "center") {
    const left = Math.floor(pad / 2);
    const right = pad - left;
    return `${" ".repeat(left)}${text}${" ".repeat(right)}`;
  }
  return `${text}${" ".repeat(pad)}`;
}
