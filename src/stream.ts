import { marked } from "marked";

export type MarkdownStreamerSpacing = "preserve" | "single" | "tight";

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
  closeCap: number;
};

type PendingBlock =
  | { kind: "table"; committed: false; md: string }
  | { kind: "table"; committed: true; md: string }
  | { kind: "indented"; md: string }
  | { kind: "quote"; md: string }
  | { kind: "fence"; fence: FenceState; md: string };

function normalizeNewlines(input: string): string {
  return input.replace(/\r\n?/g, "\n");
}

function isThematicBreak(line: string): boolean {
  return /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(line);
}

// Continuation column is the list marker plus its padding (1-4 spaces).
// A nested fence may sit up to three spaces past that column.
function listContinuationColumn(line: string): number | null {
  if (isThematicBreak(line)) return null;
  const match = /^( {0,3})([-+*]|[0-9]{1,9}[.)])(.*)$/.exec(line);
  const marker = match?.[2];
  if (!match || !marker) return null;
  const markerIndent = match[1]?.length ?? 0;
  const after = match[3] ?? "";
  if (after.trim() === "") return markerIndent + marker.length + 1;
  const whitespace = /^[ \t]+/.exec(after)?.[0];
  if (!whitespace) return null;
  const markerEnd = markerIndent + marker.length;
  const contentColumn = leadingIndent(" ".repeat(markerEnd) + whitespace);
  const padding = contentColumn - markerEnd;
  return markerEnd + (padding > 4 ? 1 : padding);
}

function isFenceStart(line: string): FenceState | null {
  const match = line.trimStart().match(/^(```+|~~~+)/);
  if (!match?.[1]) return null;
  const token = match[1];
  return { char: token[0] === "~" ? "~" : "`", len: token.length, closeCap: 3 };
}

function isFenceEnd(line: string, fence: FenceState): boolean {
  let index = 0;
  let column = 0;
  while (line[index] === " " || line[index] === "\t") {
    const next = line[index] === "\t" ? column + 4 - (column % 4) : column + 1;
    if (next > fence.closeCap) break;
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
  // Examples:
  // | --- | --- |
  // |:--- | ---:|
  // --- | ---
  // | --- |
  const trimmed = line.trim();
  if (!trimmed.includes("-") || (!trimmed.includes("|") && !trimmed.includes(":"))) return false;
  return /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/.test(trimmed);
}

function looksLikeTableRow(line: string): boolean {
  if (!line.includes("|")) return false;
  return /[^\s|]/.test(line);
}

function normalizeRenderedFragment(rendered: string): string {
  // Markdansi intentionally prefixes some blocks (e.g. headings) with a newline when rendering
  // whole documents. For streaming fragments, strip leading newlines to avoid double spacing.
  const trimmedStart = rendered.replace(/^\n+/, "");
  // For fragment streaming, normalize to a single trailing newline so spacing is controlled
  // by the streamer (blank-line collapsing) rather than renderer block heuristics.
  const trimmedEnd = trimmedStart.replace(/\n+$/, "");
  return `${trimmedEnd}\n`;
}

export function createMarkdownStreamer(options: MarkdownStreamerOptions): MarkdownStreamer {
  const render = options.render;
  const spacing: MarkdownStreamerSpacing = options.spacing ?? "single";

  let buffer = "";
  let blankStreak = 0;
  let started = false;
  let paragraphOpen = false;

  let pending: PendingBlock | null = null;
  let heldList: string | null = null;
  let listContent: number | null = null;
  let listEmpty = false;
  let listSimple = false;
  let listLazyParagraph = false;
  let listParagraphPrefix = "- paragraph";
  let quoteLazyParagraph = false;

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
    if (heldList === null) return "";
    const line = heldList;
    heldList = null;
    let out = emitRendered(line);
    for (const _blank of line.match(/\n+$/)?.[0] ?? "") out += emitBlankLine();
    return out;
  };

  const processLine = (line: string): string => {
    // Fence mode: buffer everything until the closing fence.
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

    // Quote mode: hold the whole blockquote so fences, tables and lists inside it keep their shape.
    if (pending?.kind === "quote" && line.trim().length > 0) {
      if (/^ {0,3}>/.test(line)) {
        quoteLazyParagraph = false;
        pending.md += `${line}\n`;
        return "";
      }
      // After one lazy line the quote ends in a paragraph, so a short probe decides the next one.
      const probe = quoteLazyParagraph ? "> paragraph\n" : pending.md;
      const tokens = marked.lexer(`${probe}${line}\n`, { gfm: true });
      if (tokens.length === 1 && tokens[0]?.type === "blockquote") {
        quoteLazyParagraph = true;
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

    // Blank line: flush any held header and emit spacing.
    if (line.trim().length === 0) {
      if (heldList !== null) {
        heldList += "\n";
        listLazyParagraph = false;
        return "";
      }
      return flushHeldList() + flushPending() + emitBlankLine();
    }

    if (heldList !== null && isTableSeparator(line) && heldList.includes("|")) {
      const header = `${heldList}\n${line}\n`;
      if (marked.lexer(header, { gfm: true })[0]?.type === "table") {
        heldList = null;
        listContent = null;
        pending = { kind: "table", committed: true, md: header };
        return "";
      }
    }

    // If we held a possible table header, check if this line starts a table.
    if (pending?.kind === "table" && !pending.committed) {
      if (isTableSeparator(line) && looksLikeTableRow(pending.md)) {
        const header = `${pending.md}\n${line}\n`;
        if (marked.lexer(header, { gfm: true })[0]?.type === "table") {
          const out = flushHeldList();
          pending = { kind: "table", committed: true, md: header };
          return out;
        }
      }
      const out = flushHeldList() + flushPending();
      return out + processLine(line);
    }

    // Keep the complete item, including nested lists, code and further fences.
    if (heldList !== null && listContent !== null) {
      // A blank line ends an item that has no content beyond its marker.
      if (listEmpty && heldList.endsWith("\n")) {
        listContent = null;
        return flushHeldList() + processLine(line);
      }
      let continues = leadingIndent(line) >= listContent;
      if (!continues) {
        const probe = listLazyParagraph ? listParagraphPrefix : heldList;
        const tokens = marked.lexer(`${probe}\n${line}\n`, { gfm: true });
        continues =
          tokens.length === 1 && tokens[0]?.type === "list" && tokens[0].items.length === 1;
      }
      if (continues) {
        listEmpty = false;
        if (listSimple && leadingIndent(line) >= listContent) {
          const block = marked.lexer(line.trimStart(), { gfm: true });
          listSimple =
            leadingIndent(line) < listContent + 4 &&
            block.length === 1 &&
            block[0]?.type === "paragraph";
          if (listSimple) listLazyParagraph = true;
        }
        if (leadingIndent(line) < listContent) listLazyParagraph = true;
        else if (listLazyParagraph) {
          const probe = marked.lexer(`paragraph\n${line.trimStart()}\n`, { gfm: true });
          listLazyParagraph = probe.length === 1 && probe[0]?.type === "paragraph";
        }
        heldList += `\n${line}`;
        return "";
      }
      listContent = null;
      return flushHeldList() + processLine(line);
    }

    const paragraphProbe = paragraphOpen
      ? marked.lexer(`paragraph\n${line}\n`, { gfm: true })
      : null;
    const paragraphContinuation =
      paragraphProbe?.length === 1 && paragraphProbe[0]?.type === "paragraph";
    if (
      paragraphContinuation &&
      (leadingIndent(line) >= 4 || listContinuationColumn(line) !== null)
    ) {
      let text = line.trimStart();
      if (marked.lexer(text, { gfm: true })[0]?.type !== "paragraph") {
        // Escaping the block marker retains inline parsing of a paragraph continuation.
        text = text.replace(/^([0-9]{1,9})([.)])(?=\s)/, "$1\\$2");
        text = text.replace(/^([#>*+\-`~_[<])/, "\\$1");
      }
      return emitRendered(text);
    }

    if (leadingIndent(line) >= 4 && listContent === null) {
      const out = flushHeldList() + flushPending();
      pending = { kind: "indented", md: `${line}\n` };
      return out;
    }

    if (/^ {0,3}>/.test(line)) {
      listContent = null;
      const out = flushHeldList() + flushPending();
      quoteLazyParagraph = false;
      pending = { kind: "quote", md: `${line}\n` };
      return out;
    }

    // Fence start: keep a child fence with its list item so render() can nest it.
    const fenceStart = isFenceStart(line);
    if (fenceStart) {
      listContent = null;
      const out = flushHeldList() + flushPending();
      if (leadingIndent(line) >= 4) {
        pending = { kind: "indented", md: `${line}\n` };
        return out;
      }
      pending = { kind: "fence", fence: fenceStart, md: `${line}\n` };
      return out;
    }

    const column = listContinuationColumn(line);
    if (column !== null) {
      const out = flushHeldList();
      heldList = line;
      listContent = column;
      const marker = line.match(/^( {0,3}(?:[-+*]|[0-9]{1,9}[.)]))/)?.[0] ?? "-";
      listEmpty = line.slice(marker.length).trim() === "";
      const content = marked.lexer(line.slice(marker.length).trimStart(), { gfm: true });
      listSimple = content.length === 1 && content[0]?.type === "paragraph";
      listParagraphPrefix = marker + " ".repeat(Math.max(1, column - marker.length)) + "paragraph";
      listLazyParagraph = false;
      paragraphOpen = false;
      return out;
    }

    // Potential table header: delay emission until we see the next line.
    if (looksLikeTableRow(line)) {
      const out = flushHeldList();
      listContent = null;
      pending = { kind: "table", committed: false, md: line };
      return out;
    }

    listContent = null;
    return flushHeldList() + emitRendered(line);
  };

  const push = (delta: string): string => {
    if (!delta) return "";
    buffer += normalizeNewlines(delta);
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

    out += flushHeldList();
    out += flushPending();

    return out;
  };

  const reset = () => {
    buffer = "";
    blankStreak = 0;
    started = false;
    paragraphOpen = false;
    pending = null;
    heldList = null;
    listContent = null;
    listLazyParagraph = false;
    quoteLazyParagraph = false;
    listEmpty = false;
    listSimple = false;
  };

  return { push, finish, reset };
}
