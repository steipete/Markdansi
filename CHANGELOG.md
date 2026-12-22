# Changelog

## Unreleased

## 0.4.0 (2026-12-22)

**Highlights:** Prevent accidental overwrites when file paths are blank, remove extra rows from code blocks, and check the installed version with `--version`.

- CLI: reject blank file paths and missing file option values before reading stdin or writing output, and wait for delayed input from pipes.
- Rendering: drop the trailing newline Marked leaves on code text, so indented code at the end of a file and a fence that ends in a blank line get no extra empty row. A one-line indented block at the end of a file now renders without a box. Thanks @devYRPauli (#51).
- CLI: add `--version` and `-V` and include the linked CLI, library and highlighting guides in the npm package.
- Development: update Vite, Oxfmt and Oxlint after the 24-hour cooldown.

## 0.3.10 (2026-12-21)

**Highlights:** Keep code, tables and lists intact in streamed blockquotes, wrap Unicode code safely, and update the Vite security override.

- Streaming: hold a blockquote until it ends, so fenced code, tables and lists inside it render as they do in `render()`. Thanks @devYRPauli (#47).
- Rendering: measure very large tables without argument-limit crashes, and keep grapheme clusters and ANSI controls whole when wrapping code. Thanks @SebTardif.
- Streaming: preserve one-column tables, empty table rows, and nested list fences. Thanks @SebTardif.
- Streaming: treat CRLF split across chunks as one line break, including inside code fences.
- Dependencies: refresh Marked, ANSI and hyperlink handling, Vitest, TypeScript, Oxc, pnpm and the Vite security override while retaining Node.js 22 support.

## 0.3.9 (2026-11-15)

**Highlights:** Render large documents and heavily wrapped code without argument-limit crashes, and restore automatic terminal hyperlinks.

- Rendering: avoid argument-limit crashes when dedenting large documents or boxing heavily wrapped code. Thanks @SebTardif (#37, #39).
- Links: restore automatic OSC-8 hyperlink detection and honor FORCE_HYPERLINK overrides using the supported stream detector.
- Dependencies: refresh Markdown parsing, ANSI utilities, linting, and transitive tooling while preserving Node.js 22 support and security overrides.

## 0.3.8 (2026-11-05)

**Highlights:** Preserve blockquote layout, code boxes, and nested indentation, and wrap long headings to the terminal width.

- Blockquotes: fit quoted content beside the prefix and keep code boxes, list indentation, and nested quotes intact (#35, thanks @devYRPauli).
- Headings: wrap long headings to the width, as paragraphs do (#35, thanks @devYRPauli).
- Dependencies: refresh ANSI detection, Marked, Vitest, Node.js types, and Oxc tooling while preserving the Node.js 22 floor.

## 0.3.7 (2026-10-23)

**Highlights:** Restore OSC progress controls lost in 0.3.6 and preserve literal Markdown in streamed fenced code.

- Wrapping: preserve input OSC progress controls in rendered and streamed output, fixing a regression in 0.3.6 while retaining CJK wrapping, styles, and hyperlinks.
- Streaming: keep fenced code buffered until a valid closing fence, preserving literal Markdown after fence-like body lines (#32, thanks @SebTardif).

## 0.3.6 (2026-10-21)

**Highlights:** Wrap Chinese, Japanese, and Korean text correctly in terminals while preserving styles and hyperlinks.

- Wrapping: wrap unspaced Chinese, Japanese, and Korean text by terminal columns while preserving punctuation, graphemes, styles, and hyperlinks (#28, thanks @xwjdsh).
- Dependencies: refresh Marked, Node.js types, Vitest, and Oxc development tools within the existing runtime requirements.
- Development: update pnpm to 11.28.6 and refresh Oxc formatting and linting tools.

## 0.3.5 (2026-10-11)

**Highlights:** Preserve literal Markdown in streamed code blocks, fix nested-list and wrapping layout, and remove a high-severity development dependency vulnerability.

- Streaming: buffer unlabelled fenced code until its closing fence, preserving literal Markdown inside the block.
- Lists: indent every nested level, preserve code indentation, and fit item content beside its marker (#21, thanks @devYRPauli).
- Wrapping: stop leaving a stray letter on the previous line when an orphan phrase like `with  the` has extra spaces (#20, thanks @devYRPauli).
- Dependencies: refresh Vite and compatible transitive packages, removing vulnerable source-map-js 1.2.1 from development tooling.
- Dependencies: refresh runtime packages and development tools, preserving numeric-reference validation and single-pass entity decoding with Marked 18.1.
- Internal: share code-block merging and streamed block buffering while preserving rendered output (#23, thanks @copiumnicus).

## 0.3.4 (2026-09-13)

- Dependencies: update Marked for fixes to nested links, emphasis, and blockquote parsing.
- Development: refresh pnpm, Node.js types, and Oxc linting/formatting tools.

## 0.3.3 (2026-08-02)

- Dependencies: update Chalk 6, Marked, string-width, and build tooling, including current PostCSS security fixes.
- Themes: apply named, hex, and ANSI-256 foreground/background colors, fixing Solarized block code styling.
- CLI: restore support for the `solarized`, `monochrome`, and `contrast` built-in themes.

## 0.3.2 (2026-07-01)

- CLI: apply documented table/code rendering flags and reject invalid, missing, or unknown options with clear errors (#7).

## 0.3.1 (2026-06-11)

- Replace the unified/micromark parser graph with Marked and use one TypeScript compiler, substantially reducing install size and package count.

## 0.3.0 (2026-06-10)

- CLI: support `markdansi file.md` positional input files (#3, thanks @risenowrise).
- Fix table truncation for styled, linked, CJK, and emoji cells without leaking ANSI/OSC state (#4, thanks @devYRPauli).

## 0.2.1 (2026-01-10)

- Fix table padding math so headers/cells don't truncate early.
- Fix `tableTruncate=false` wrapping so multi-line cells don't shift columns into separate rows.
- Fix CLI "executed directly" detection for paths containing `..` segments.

## 0.2.0 (2025-12-26)

- **Streaming (hybrid blocks):** add `createMarkdownStreamer()` for append-only, scrollback-safe streaming.
- Streaming: normalize fragment rendering to avoid double blank lines in scrollback-safe mode.
- **Breaking:** remove `createLiveRenderer`.

## 0.1.7 (2025-12-19)

- Avoid orphaned trailing articles/prepositions at the end of wrapped lines.

## 0.1.6 (2025-12-19)

- Collapse soft line breaks inside paragraphs/list items into spaces while preserving hard breaks.
- Trim indentation artifacts on soft-wrapped lines (e.g. list item continuations).
- Add regression coverage for soft/hard break normalization.

## 0.1.5 (2025-12-18)

### Highlights

- Add a live in-place renderer (`createLiveRenderer`) that can re-render markdown streams with synchronized output framing.
- Fix live redraw correctness for wrapped lines via row-aware cursor movement.
- Expand test coverage for live rendering edge cases (shrink/clear, cursor hide, newline normalization).

## 0.1.4 (2025-12-18)

### Highlights

- Fix TSX/CommonJS consumers failing to resolve the package export by adding a `default` export condition (issue #1).

## 0.1.3 (2025-11-18)

### Highlights

- Collapse bulletized/fenced lists of code blocks into a single block to avoid per-line boxes in chatty patches.
- Auto-tag unfenced diffs (`diff --git` / `--- a/` / `@@`) and render them as `diff` code blocks without wrapping so alignment stays intact.
- Render single-line code blocks without a surrounding box; multi-line blocks keep boxes.
- Added regression tests for code-list collapsing, diff detection/no-wrap, and single-line unboxed rendering.

## 0.1.2 (2025-11-17)

### Highlights

- Normalize link/reference definitions that spill titles onto indented lines so they render as plain text instead of boxed code (fixes pasted blog footnotes).
- Code box headers now pad with dashes when the label is shorter than the body line length; added regression coverage.
- Added tests covering footnote-style continuations and header padding; ensured docs/README/spec mention the behavior.
- Reference blocks now render with a single blank line before the first definition and no extra blank lines between entries, matching common Markdown viewers.

## 0.1.1 (2025-11-17)

### Highlights

- Prettier defaults: tables truncate to fit with `…`, code blocks wrap to width, and unicode table borders remain on by default.
- Default theme brightened (cyan inline code, green block code, yellow table headers).
- Code block wrapping now respects width when enabled and keeps gutters aligned.
- Added built-in themes `solarized`, `monochrome`, `contrast`; theme export remains frozen map.
- Migrated source/tests to TypeScript; package is ESM (NodeNext). `prepare` runs full compile to `dist/`.
- Added CLI flags for table/code options; expanded tests for tables/code/gutter/theme defaults.
- Docs/spec/README updated; published as `markdansi@0.1.1` on npm.
- Code box header now embeds `[lang]` label in the top border; added tests for long labels, no-label cases, and gutters.

## 0.1.0 (2025-11-16)

### Highlights

- Markdown → ANSI renderer with GFM support (tables, task lists, strikethrough).
- OSC‑8 hyperlinks with auto‑detection, fallback to `label (url)` when disabled.
- Inline and block themes (`inlineCode` / `blockCode`) with `code` fallback; exported frozen `themes`.
- Configurable wrapping, list indentation (`listIndent`), and blockquote prefix (`quotePrefix`).
- Table rendering with GFM alignments and width-aware padding.
- Highlighter hook for code blocks (pluggable, no built-in highlighting).
- CLI flags: `--no-wrap`, `--no-color`, `--no-links`, `--width`, `--theme`, `--list-indent`, `--quote-prefix`.
- Strict linting (Biome), high test coverage (~96%), types emitted via `pnpm types`.

### Notes

- Code blocks never hard-wrap; long lines may overflow; `[lang]` label shown when provided.
- `strip()` renders with colors/links disabled but honors wrap/width/layout options.
- Package files include src, dist/index.d.ts, README, LICENSE, docs/spec.
