# Markdown rendering

Markdansi converts GitHub Flavored Markdown into terminal text. See the [library reference](https://github.com/steipete/Markdansi/blob/main/docs/library.md) for options and the [CLI reference](https://github.com/steipete/Markdansi/blob/main/docs/cli.md) for flags. The package is ESM. CommonJS callers can use `import("markdansi")`.

## Rendering pipeline

1. Remove shared indentation, then use Marked's GFM lexer. Keep the block and inline data needed for terminal layout. Decode character references in prose and URLs once, leaving code literal.
2. Rejoin indented reference titles, flatten code-only lists and merge adjacent code blocks with matching languages. Recognize unlabeled diffs after merging.
3. Resolve the theme and terminal capabilities. Render nested blocks within the columns left after quote prefixes and list markers. Measure terminal columns without ANSI or OSC sequences.
4. Wrap prose at spaces and CJK grapheme boundaries, keeping punctuation with its text. Carry open styles and links across line breaks. Preserve hard breaks and allow an unbreakable word to overflow.

## Code and tables

Single-line code blocks render without a box. Multi-line blocks can show a box, a language label and a line-number gutter. Code wraps at grapheme boundaries unless wrapping is disabled or the language is `diff`. The optional highlighter receives each segment after wrapping, before the gutter and borders.

Table layout measures each rendered cell, caps its preferred column width at 40 columns including padding, then shrinks the widest columns to fit. A minimum width reserves space for content and the truncation marker. Tables can overflow if the minimums exceed the available width. A row is as tall as its tallest wrapped cell.

## Streaming

The streamer writes append-only fragments. Ordinary complete lines can render immediately. Fences, quotes, list items, indented code and possible tables need more context. Call `finish()` to flush the last fragment. Each fragment must render independently of previous terminal state.
