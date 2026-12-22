# Library reference

Markdansi is an ESM package for Node.js 22 and newer. Its main entry point exports `render`, `createRenderer`, `strip`, `createMarkdownStreamer`, and `themes`, along with the TypeScript types `RenderOptions`, `Theme`, and `ThemeName`.

CommonJS code can load the package asynchronously:

```js
void import("markdansi").then(({ render }) => {
  console.log(render("# Hello"));
});
```

## Rendering functions

`render(markdown, options)` renders one Markdown string. `createRenderer(options)` binds options and returns a reusable render function. `strip(markdown, options)` preserves layout and wrapping while disabling ANSI styles and OSC-8 links.

## Render options

| Option          | Type and default                         | Effect                                                   |
| --------------- | ---------------------------------------- | -------------------------------------------------------- |
| `wrap`          | `boolean`, `true`                        | Enable hard wrapping.                                    |
| `width`         | `number`, terminal width or 80           | Set the target width while wrapping is enabled.          |
| `color`         | `boolean`, TTY-dependent                 | Enable ANSI styling. `false` also disables OSC-8 output. |
| `hyperlinks`    | `boolean`, auto-detected                 | Enable OSC-8 hyperlinks.                                 |
| `theme`         | theme name or `Theme`, `default`         | Select a built-in or custom theme.                       |
| `listIndent`    | `number`, `2`                            | Set spaces per nested list level.                        |
| `quotePrefix`   | `string`, `│ `                           | Set the prefix for blockquote lines.                     |
| `tableBorder`   | `unicode`, `ascii`, or `none`; `unicode` | Select the table border style.                           |
| `tablePadding`  | `number`, `1`                            | Set padding on each side of cell content.                |
| `tableDense`    | `boolean`, `false`                       | Reduce separator rows.                                   |
| `tableTruncate` | `boolean`, `true`                        | Truncate cells to their calculated width.                |
| `tableEllipsis` | `string`, `…`                            | Set the truncation marker.                               |
| `codeBox`       | `boolean`, `true`                        | Draw a box around fenced code.                           |
| `codeGutter`    | `boolean`, `false`                       | Show one-based code line numbers.                        |
| `codeWrap`      | `boolean`, `true`                        | Wrap code lines to the available width.                  |
| `highlighter`   | function                                 | Style each code segment after wrapping.                  |

The built-in theme names are `default`, `dim`, `bright`, `solarized`, `monochrome`, and `contrast`. Theme entries accept named colors, `#rrggbb` colors, numeric ANSI-256 colors, and style flags.

## Rendering behavior

- GitHub Flavored Markdown covers headings, paragraphs, blockquotes, fenced and indented code, tables, ordered and unordered lists, task lists, links, autolinks, emphasis, strong text, and strikethrough.
- Each nested list level adds `listIndent` spaces. Item content wraps to the width left beside its marker; continuation lines use `listIndent` spaces and retain child list or code indentation.
- Blockquotes reserve the prefix width before laying out child blocks, preserving code borders, list indentation, and nested quote prefixes. Long headings wrap to the available width.
- Tables use Unicode borders by default, honor GFM alignment, and shrink or truncate cells to fit the render width where possible.
- Multi-line fenced code uses a box by default, displays a language label when present, and can wrap or show a line-number gutter. Single-line code stays unboxed. Diff blocks do not wrap. Large documents, tables, and heavily wrapped code blocks are measured without depending on the runtime argument-count limit. Code wraps on whole grapheme clusters and preserves ANSI control sequences.
- Streaming keeps fenced code buffered until a closer of the same marker with at least the opening length, only spaces or tabs after it. A top-level closer may use up to three leading spaces; a fence under a list item may also close at that item's indent. A top-level four-space indented block stays literal code.
- Links use OSC-8 when enabled and supported; automatic detection honors the terminal capabilities and `FORCE_HYPERLINK` override. Without hyperlinks, inline links render as `label (URL)` and autolinks render as the URL.
- `wrap: false` disables hard wrapping. Table truncation is controlled separately by `tableTruncate`.
- Paragraphs and wrapped table cells keep source spacing within phrases when moving trailing articles or prepositions to the next line.
- Chinese, Japanese, and Korean text can wrap without spaces, preserving grapheme clusters, styles, and hyperlinks. Opening punctuation stays with the following text; closing punctuation stays with the preceding text. Unbreakable words or punctuation groups wider than the available width can still overflow.
- With `color: true`, wrapping preserves input terminal controls such as OSC progress sequences once and in order, including during streaming. With `color: false`, input ANSI controls are stripped along with generated styles.
- Reference definitions with indented title continuations are kept together instead of becoming boxed code.
- Text character references are decoded once. Invalid numeric references become `�`, and references inside code stay literal.

Markdansi does not render images, footnotes, or math, and it does not interpret raw HTML or bundle a syntax highlighter.

A final newline terminates the last code line. Intentional blank lines at the end of a fence still occupy rows.

## Streaming

`createMarkdownStreamer(options)` accepts appended Markdown chunks through `push()` and flushes remaining content through `finish()`. `reset()` clears its state for reuse.

The `hybrid` mode emits complete ordinary lines immediately. CRLF counts as one newline even when the two characters arrive in separate chunks. The `spacing` option accepts `preserve`, `single` (the default), or `tight`.

The streamer buffers these blocks to preserve their layout.

- List items include continuation text, nested lists and child fences.
- Consecutive lines with a `>` marker form a blockquote. The first unmarked line ends the quote.
- Backtick and tilde fences stay buffered until their closing fence, including when the opener has no language label.
- Tables need a pipe in the header to distinguish them from ordinary lines. One-column tables, pipe-free body rows and empty cells stay together until a Markdown block boundary.

The supplied `render(markdown)` callback must return a self-contained fragment without relying on prior terminal state. Streaming output is append-only and does not move the cursor.
