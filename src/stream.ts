import { marked } from "marked";

type MarkdownStreamerSpacing = "preserve" | "single" | "tight";

export type MarkdownStreamer = {
  /**
   * Push an appended Markdown delta (chunk) into the streamer.
   * Returns ANSI text to write to the terminal (append-only).
   */
  push: (delta: string) => string;
  /**
   * Flush remaining buffered content and finish the stream.
   * Optionally accepts one last delta.
   */
  finish: (finalDelta?: string) => string;
  /**
   * Reset internal state (buffer, fence/table detection, spacing).
   */
  reset: () => void;
};

export type MarkdownStreamerOptions = {
  /**
   * Function used to render a Markdown fragment (block or line) to ANSI.
   * Must be pure (no cursor control) and must not rely on prior terminal state.
   */
  render: (markdown: string) => string;
  /**
   * Hybrid streaming: emit complete lines immediately, but buffer multi-line
   * constructs (fenced code blocks + tables) until they are complete.
   *
   * This is designed for terminal scrollback safety: no in-place redraw, no cursor moves.
   */
  mode?: "hybrid";
  /**
   * Controls how blank lines are emitted.
   * - preserve: emit blank lines exactly as received
   * - single: collapse consecutive blank lines to a single blank line
   * - tight: drop blank lines entirely (dense output)
   */
  spacing?: MarkdownStreamerSpacing;
};

type FenceState = {
  char: "`" | "~";
  len: number;
};

type PendingBlock =
  | { kind: "table"; committed: boolean; md: string }
  | { kind: "indented"; md: string }
  | { kind: "quote"; md: string }
  | { kind: "fence"; fence: FenceState; md: string };

function isThematicBreak(line: string): boolean {
  return /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(line);
}

// Continuation column is the list marker plus its padding (1-4 spaces).
// A nested fence may sit up to three spaces past that column.
function listMarker(line: string) {
  if (isThematicBreak(line)) return null;
  const match = /^( {0,3}(?:[-+*]|[0-9]{1,9}[.)]))(.*)$/.exec(line);
  const marker = match?.[1];
  if (!match || !marker) return null;
  const after = match[2] ?? "";
  const content = after.trimStart();
  const whitespace = /^[ \t]+/.exec(after)?.[0];
  if (content && !whitespace) return null;
  const padding = content
    ? leadingIndent(" ".repeat(marker.length) + whitespace) - marker.length
    : 1;
  const column = marker.length + (padding > 4 ? 1 : padding);
  return { marker, column, content };
}

function isFenceStart(line: string): FenceState | null {
  const match = line.trimStart().match(/^(```+|~~~+)/);
  if (!match?.[1]) return null;
  const token = match[1];
  return { char: token[0] === "~" ? "~" : "`", len: token.length };
}

function isFenceEnd(line: string, fence: FenceState): boolean {
  let index = 0;
  let column = 0;
  while (line[index] === " " || line[index] === "\t") {
    const next = line[index] === "\t" ? column + 4 - (column % 4) : column + 1;
    if (next > 3) break;
    column = next;
    index += 1;
  }
  const rest = line.slice(index);
  if (!rest.startsWith(fence.char)) return false;
  let count = 0;
  while (rest[count] === fence.char) count += 1;
  if (count < fence.len) return false;
  return /^[ \t]*$/.test(rest.slice(count));
}

function isQuoteLine(line: string): boolean {
  return /^ {0,3}>/.test(line);
}

function leadingIndent(line: string): number {
  let column = 0;
  for (const char of line) {
    if (char === " ") column += 1;
    else if (char === "\t") column += 4 - (column % 4);
    else break;
  }
  return column;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-") || (!trimmed.includes("|") && !trimmed.includes(":"))) return false;
  return /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/.test(trimmed);
}

function looksLikeTableRow(line: string): boolean {
  if (!line.includes("|")) return false;
  return /[^\s|]/.test(line);
}

function normalizeRenderedFragment(rendered: string): string {
  // The streamer owns spacing between fragments.
  const trimmedEnd = rendered.replace(/^\n+|\n+$/g, "");
  return `${trimmedEnd}\n`;
}

export function createMarkdownStreamer(options: MarkdownStreamerOptions): MarkdownStreamer {
  const render = options.render;
  const spacing: MarkdownStreamerSpacing = options.spacing ?? "single";

  let buffer = "";
  let endedWithCR = false;
  let blankStreak = 0;
  let started = false;
  let paragraphOpen = false;

  let pending: PendingBlock | null = null;
  let list: {
    md: string;
    column: number;
    empty: boolean;
    simple: boolean;
    lazyParagraph: boolean;
    paragraphPrefix: string;
  } | null = null;

  const emitBlankLine = () => {
    paragraphOpen = false;
    if (!started) return "";
    if (spacing === "tight") return "";
    if (spacing === "single" && blankStreak >= 1) return "";
    blankStreak += 1;
    return "\n";
  };

  const emitRendered = (markdown: string) => {
    if (!markdown) return "";
    blankStreak = 0;
    started = true;
    paragraphOpen = marked.lexer(markdown, { gfm: true }).at(-1)?.type === "paragraph";
    return normalizeRenderedFragment(render(markdown));
  };

  const flushPending = () => {
    if (!pending) return "";
    let md = pending.md;
    let trailingBlanks = 0;
    if (pending.kind === "indented") {
      trailingBlanks = (md.match(/(?:\n[ \t]*)+$/)?.[0].match(/\n/g)?.length ?? 1) - 1;
      // Preserve literal code when the renderer dedents standalone fragments.
      const code = md.replace(/^(?: {0,3}\t| {4})/gm, "").replace(/(?:\n[ \t]*)+$/, "");
      let fenceLength = 3;
      for (const match of code.matchAll(/`+/g))
        fenceLength = Math.max(fenceLength, match[0].length + 1);
      const fence = "`".repeat(fenceLength);
      md = `${fence}\n${code}\n${fence}\n`;
    }
    pending = null;
    let out = emitRendered(md);
    for (let index = 0; index < trailingBlanks; index += 1) out += emitBlankLine();
    return out;
  };

  const flushHeldList = (): string => {
    if (!list) return "";
    const line = list.md;
    list = null;
    let out = emitRendered(line);
    for (const _blank of line.match(/\n+$/)?.[0] ?? "") out += emitBlankLine();
    return out;
  };

  const processLine = (line: string): string => {
    if (pending?.kind === "fence") {
      pending.md += `${line}\n`;
      if (isFenceEnd(line, pending.fence)) {
        return flushPending();
      }
      return "";
    }

    if (pending?.kind === "indented") {
      if (line.trim() === "" || leadingIndent(line) >= 4) {
        pending.md += `${line}\n`;
        return "";
      }
      return flushPending() + processLine(line);
    }

    // Only explicit quote markers continue a streamed quote.
    if (pending?.kind === "quote") {
      if (isQuoteLine(line)) {
        pending.md += `${line}\n`;
        return "";
      }
      return flushPending() + processLine(line);
    }

    // Committed table mode: keep a pipe row even when every cell is empty.
    if (pending?.kind === "table" && pending.committed) {
      if (line.trim().length === 0) {
        return flushPending() + emitBlankLine();
      }
      const probe = `| x |\n| - |\n${line}\n`;
      const table = marked.lexer(probe, { gfm: true })[0];
      if (table?.type !== "table" || table.raw.length !== probe.length) {
        return flushPending() + processLine(line);
      }
      pending.md += `${line}\n`;
      return "";
    }

    if (line.trim().length === 0) {
      if (list) {
        list.md += "\n";
        list.lazyParagraph = false;
        return "";
      }
      return flushPending() + emitBlankLine();
    }

    // A header beginning with a dash can initially look like a list.
    const candidate = pending?.kind === "table" ? pending.md : list?.md;
    if (candidate?.includes("|") && isTableSeparator(line)) {
      const header = `${candidate}\n${line}\n`;
      if (marked.lexer(header, { gfm: true })[0]?.type === "table") {
        list = null;
        pending = { kind: "table", committed: true, md: header };
        return "";
      }
    }
    if (pending?.kind === "table") return flushPending() + processLine(line);

    const indent = leadingIndent(line);
    // Keep the complete item, including nested lists, code and further fences.
    if (list) {
      // A blank line ends an item that has no content beyond its marker.
      if (list.empty && list.md.endsWith("\n")) {
        return flushHeldList() + processLine(line);
      }
      let continues = indent >= list.column;
      if (!continues) {
        const probe = list.lazyParagraph ? list.paragraphPrefix : list.md;
        const tokens = marked.lexer(`${probe}\n${line}\n`, { gfm: true });
        continues =
          tokens.length === 1 && tokens[0]?.type === "list" && tokens[0].items.length === 1;
      }
      if (continues) {
        list.empty = false;
        if (list.simple && indent >= list.column) {
          const block = marked.lexer(line.trimStart(), { gfm: true });
          list.simple =
            indent < list.column + 4 && block.length === 1 && block[0]?.type === "paragraph";
          if (list.simple) list.lazyParagraph = true;
        }
        if (indent < list.column) list.lazyParagraph = true;
        else if (list.lazyParagraph) {
          const probe = marked.lexer(`paragraph\n${line.trimStart()}\n`, { gfm: true });
          list.lazyParagraph = probe.length === 1 && probe[0]?.type === "paragraph";
        }
        list.md += `\n${line}`;
        return "";
      }
      return flushHeldList() + processLine(line);
    }

    const item = listMarker(line);
    const paragraphProbe =
      paragraphOpen && (indent >= 4 || item)
        ? marked.lexer(`paragraph\n${line}\n`, { gfm: true })
        : null;
    if (paragraphProbe?.length === 1 && paragraphProbe[0]?.type === "paragraph") {
      let text = line.trimStart();
      if (marked.lexer(text, { gfm: true })[0]?.type !== "paragraph") {
        // Escaping the block marker retains inline parsing of a paragraph continuation.
        text = text.replace(/^([0-9]{1,9})([.)])(?=\s)/, "$1\\$2");
        text = text.replace(/^([#>*+\-`~_[<])/, "\\$1");
      }
      return emitRendered(text);
    }

    if (indent >= 4) {
      pending = { kind: "indented", md: `${line}\n` };
      return "";
    }

    if (isQuoteLine(line)) {
      pending = { kind: "quote", md: `${line}\n` };
      return "";
    }

    const fence = isFenceStart(line);
    if (fence) {
      pending = { kind: "fence", fence, md: `${line}\n` };
      return "";
    }

    if (item) {
      const { column, marker, content } = item;
      const tokens = marked.lexer(content, { gfm: true });
      list = {
        md: line,
        column,
        empty: !content,
        simple: tokens.length === 1 && tokens[0]?.type === "paragraph",
        lazyParagraph: false,
        paragraphPrefix: marker + " ".repeat(column - marker.length) + "paragraph",
      };
      paragraphOpen = false;
      return "";
    }

    if (looksLikeTableRow(line)) {
      pending = { kind: "table", committed: false, md: line };
      return "";
    }

    return emitRendered(line);
  };

  const push = (delta: string): string => {
    if (!delta) return "";
    // A CR already emitted a newline, even when its LF arrives in another chunk.
    const text = endedWithCR && delta.startsWith("\n") ? delta.slice(1) : delta;
    endedWithCR = delta.endsWith("\r");
    buffer += text.replace(/\r\n?/g, "\n");
    let out = "";
    while (true) {
      const idx = buffer.indexOf("\n");
      if (idx < 0) break;
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      out += processLine(line);
    }
    return out;
  };

  const finish = (finalDelta?: string): string => {
    let out = "";
    if (finalDelta) out += push(finalDelta);

    if (buffer.length > 0) {
      out += processLine(buffer);
      buffer = "";
    }

    endedWithCR = false;
    out += flushHeldList();
    out += flushPending();

    return out;
  };

  const reset = () => {
    buffer = "";
    endedWithCR = false;
    blankStreak = 0;
    started = false;
    paragraphOpen = false;
    pending = null;
    list = null;
  };

  return { push, finish, reset };
}
