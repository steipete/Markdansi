import { describe, expect, it, vi } from "vitest";
import { marked } from "marked";

import { createMarkdownStreamer, render } from "../src/index.js";

const renderNoColor = (markdown: string) =>
  render(markdown, { width: 60, wrap: true, color: false, hyperlinks: false });

describe("markdown streamer (hybrid)", () => {
  it("buffers until newline for regular lines", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("Hello")).toBe("");
    expect(s.push(" world\n")).toBe("Hello world\n");
  });

  it.each([4, 5])("closes a list fence that is indented %i spaces", (spaces) => {
    const pad = " ".repeat(spaces);
    const markdown = `- item\n${pad}\`\`\`\n${pad}const x = 1\n${pad}\`\`\`\n\nnext\n`;
    const streamed = createMarkdownStreamer({ render: renderNoColor }).finish(markdown);
    expect(streamed).not.toContain("```");
    expect(streamed).toContain("const x = 1");
    expect(streamed).toContain("next");

    const s = createMarkdownStreamer({ render: renderNoColor });
    const opened = s.push(`- item\n${pad}\`\`\`\n${pad}const x = 1\n${pad}\`\`\`\n`);
    expect(opened).toBe("");
    const completed = s.push("\nnext\n");
    expect(completed).toContain("const x = 1");
    expect(completed).not.toContain("```");
    expect(completed).toContain("next");
    expect(s.finish()).not.toContain("next");
  });

  it.each([" ```", "  ```"])("closes %j when the closer has three spaces", (opener) => {
    const markdown = `${opener}\ncode\n   \`\`\`\n`;
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push(`${opener}\ncode\n`)).toBe("");
    const closed = s.push("   ```\n");
    expect(closed).toContain("code");
    expect(s.push("after\n")).toContain("after");
    expect(closed.trimEnd()).toBe(renderNoColor(markdown).trimEnd());
  });

  it("keeps a four-space body line inside a zero-indent fence", () => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push("```\n    body\n")).toBe("");
    expect(s.push("```\n")).toContain("    body");
    expect(s.finish()).toBe("");
  });

  it("buffers a deeply indented list fence", () => {
    const markdown = "123456. item\n        ~~~\n        **literal**\n        ~~~\n";
    const s = createMarkdownStreamer({ render: renderNoColor });
    let streamed = s.push("123456. item\n");
    const opener = s.push("        ~~~\n");
    expect(opener).toBe("");
    streamed += opener;
    const body = s.push("        **literal**\n");
    expect(body).toBe("");
    streamed += body;
    streamed += s.push("        ~~~\n");
    streamed += s.finish();
    expect(streamed.trimEnd()).toBe(renderNoColor(markdown).trimEnd());
  });

  it("keeps a top-level indented code fence literal", () => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push("before\n\n")).toContain("before");
    expect(s.push("    ```\n    **literal**\n    ```\n")).toBe("");
    const rest = s.finish("\nafter");
    expect(rest).toContain("```");
    expect(rest).toContain("**literal**");
    expect(rest).toContain("after");
  });

  it("buffers a tab-prefixed fence", () => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push("\t~~~\n")).toBe("");
    expect(s.push("\t**literal**\n")).toBe("");
    expect(s.push("\t~~~\n")).toBe("");
    const output = s.finish();
    expect(output.match(/~~~ /g)).toHaveLength(2);
    expect(output).toContain("**literal**");
  });

  it("does not close a fence on a body line that only starts with the marker", () => {
    const markdown = "```\n```js\n**literal**\n    ```\n```\n";
    const streamed = createMarkdownStreamer({ render: renderNoColor }).finish(markdown);
    expect(streamed.trimEnd()).toBe(renderNoColor(markdown).trimEnd());
  });

  it.each(["```js", "    ```", "\t```", "```\u00a0", "``", "~~~"])(
    "keeps buffering after a non-closing fence line: %j",
    (line) => {
      const s = createMarkdownStreamer({ render: renderNoColor });
      expect(s.push("```\n")).toBe("");
      expect(s.push(`${line}\n**literal**\n`)).toBe("");
      expect(s.push("```\n")).toContain("**literal**");
      expect(s.finish()).toBe("");
    },
  );

  it.each([
    ["```", "```"],
    ["```", "   ```` \t"],
    ["~~~~", "  ~~~~~"],
  ])("flushes %s on its valid closer %j", (opener, closer) => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push(`${opener}\n**literal**\n`)).toBe("");
    expect(s.push(`${closer}\n`)).toContain("**literal**");
    expect(s.push("**after**\n")).toBe("after\n");
  });

  it("buffers fenced code blocks until the closing fence", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("```txt\n")).toBe("");
    expect(s.push("line 1\n")).toBe("");
    expect(s.push("```\n")).not.toBe("");
  });

  it.each(["```", "~~~", "````"])("buffers unlabelled %s fences and preserves code", (fence) => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    const code = "**literal**\n- keep marker\n";
    expect(s.push(`${fence}\n`)).toBe("");
    expect(s.push(code)).toBe("");
    expect(s.finish(fence)).toBe(`${renderNoColor(`${fence}\n${code}${fence}`).trimEnd()}\n`);
    expect(s.finish()).toBe("");
  });

  it("flushes an unclosed unlabelled fence on finish", () => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    expect(s.push("```\n**literal**\n")).toBe("");
    expect(s.finish()).toBe("**literal**\n");
  });

  it("streams a one-column table the same way render does", () => {
    for (const markdown of [
      "| Col |\n|---|\n| data |\n",
      "| Col |\n|:---:|\n| data |\n",
      "| Col |\n| --- |\n| data |\n",
    ]) {
      const streamed = createMarkdownStreamer({ render: renderNoColor }).finish(markdown);
      expect(streamed).toBe(`${renderNoColor(markdown).trimEnd()}\n`);
    }
    const bare = createMarkdownStreamer({ render: renderNoColor }).finish("---\n");
    expect(bare).toBe(`${renderNoColor("---\n").trimEnd()}\n`);
  });

  it("buffers tables until a non-table line", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("| A | B |\n")).toBe("");
    expect(s.push("|---|---|\n")).toBe("");
    expect(s.push("| 1 | 2 |\n")).toBe("");
    const out = s.push("\n");
    expect(out).toContain("A");
    expect(out).toContain("B");
  });

  it("trims markdansi heading leading newline for fragment streaming", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    const out = s.push("## Heading\n");
    expect(out.startsWith("\n")).toBe(false);
    expect(out).toContain("Heading\n");
  });

  it("does not introduce extra blank lines around headings", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "single",
    });
    const out = s.push("## Overview\n\n- One\n\n## Key Evidence\n- Two\n") + s.finish();
    expect(out).not.toContain("\n\n\n");
  });

  it("collapses consecutive blank lines in single spacing mode", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "single",
    });
    const out = s.push("A\n\n\nB\n") + s.finish();
    expect(out).toContain("A\n\nB\n");
    expect(out).not.toContain("A\n\n\nB\n");
  });

  it("drops leading blank lines before first content", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "single",
    });
    const out = s.push("\n\nA\n") + s.finish();
    expect(out.startsWith("\n")).toBe(false);
    expect(out).toContain("A\n");
  });

  it("preserves consecutive blank lines in preserve mode", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    const out = s.push("A\n\n\nB\n") + s.finish();
    expect(out).toContain("A\n\n\nB\n");
  });

  it("flushes a held table header when the next line is not a separator", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("| A |\n")).toBe("");
    const out = s.push("Not a table\n");
    const idxHeader = out.indexOf("A");
    const idxLine = out.indexOf("Not a table");
    expect(idxHeader).toBeGreaterThanOrEqual(0);
    expect(idxLine).toBeGreaterThan(idxHeader);
  });

  it("flushes tables before a heading and continues rendering", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("| A | B |\n")).toBe("");
    expect(s.push("|---|---|\n")).toBe("");
    expect(s.push("| 1 | 2 |\n")).toBe("");
    const out = s.push("## Next\n");
    expect(out).toContain("A");
    expect(out).toContain("Next");
  });

  it("keeps an empty streamed table row that render keeps", () => {
    const markdown = "| A | B |\n|---|---|\n|   |   |\n| 1 | 2 |\n";
    const streamed = createMarkdownStreamer({ render: renderNoColor }).finish(markdown);
    expect(streamed).toBe(`${renderNoColor(markdown).trimEnd()}\n`);

    for (const existing of ["| A | B |\n", "| A | B |\n|---|---|\n| 1 | 2 |\n"]) {
      const out = createMarkdownStreamer({ render: renderNoColor }).finish(existing);
      expect(out).toBe(`${renderNoColor(existing).trimEnd()}\n`);
    }
  });

  it("flushes unterminated fenced code blocks on finish", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("```txt\n")).toBe("");
    expect(s.push("code\n")).toBe("");
    const out = s.finish();
    expect(out).toContain("code");
  });

  it("flushes a final buffered line on finish", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("Hello")).toBe("");
    const out = s.finish();
    expect(out).toContain("Hello\n");
  });

  it("reset clears buffered state", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    expect(s.push("| A | B |\n")).toBe("");
    s.reset();
    const out = s.push("Hi\n") + s.finish();
    expect(out).toContain("Hi\n");
    expect(out).not.toContain("A");
  });

  it.each(["| A | B |\n", "| A | B |\n|---|---|\n| 1 | 2 |\n", "```txt\nunfinished code\n"])(
    "reset discards pending blocks and spacing: %j",
    (markdown) => {
      const s = createMarkdownStreamer({ render: renderNoColor, spacing: "preserve" });
      expect(s.push("Before\n\n")).toBe("Before\n\n");
      expect(s.push(markdown)).toBe("");
      s.reset();
      expect(s.push("\nAfter\n") + s.finish()).toBe("After\n");
    },
  );

  it.each(["| A | B |", "| A | B |\n|---|---|\n| 1 | 2 |"])(
    "finish flushes a pending header or table exactly once: %j",
    (markdown) => {
      const s = createMarkdownStreamer({ render: renderNoColor });
      expect(s.push(markdown)).toBe("");
      expect(s.finish()).toBe(`${renderNoColor(markdown).trimEnd()}\n`);
      expect(s.finish()).toBe("");
    },
  );

  it("flushes a table before buffering a fence and resumes after the fence", () => {
    const s = createMarkdownStreamer({ render: renderNoColor });
    const table = "| A | B |\n|---|---|\n| 1 | 2 |\n";
    expect(s.push(table)).toBe("");
    expect(s.push("```txt\n")).toBe(`${renderNoColor(table).trimEnd()}\n`);
    expect(s.push("inside\n")).toBe("");
    expect(s.finish("```\nAfter")).toBe("inside\nAfter\n");
    expect(s.finish()).toBe("");
  });

  it("normalizes CRLF newlines", () => {
    const s = createMarkdownStreamer({
      render: renderNoColor,
      spacing: "preserve",
    });
    const out = s.push("A\r\nB\r\n") + s.finish();
    expect(out).toContain("A\n");
    expect(out).toContain("B\n");
    expect(out).not.toContain("\r");
  });
});

describe("stream block boundaries", () => {
  it("preserves literal fence markers in indented code at EOF", () => {
    const stream = createMarkdownStreamer({ render: renderNoColor });
    const result = stream.finish("before\n\n    ```\n    **literal**\n    ```\n");
    expect(result.match(/│ ```/g)).toHaveLength(2);
    expect(result).toContain("│ **literal**");
  });
  it.each([
    "- Run a | b\n    ```\n    code\n    ```\n\nafter\n",
    "- item\n  ```\n\t**literal**\n  ```\nafter\n",
    "- item\n  ```\n  child\n```\n**literal**\n```\n",
    "- item\n\n    ```\n    child\n    ```\n\nafter\n",
    "| Col |\n|---|\nvalue\n| second |\n",
  ])("matches rendering across block boundaries: %j", (markdown) => {
    const stream = createMarkdownStreamer({ render: renderNoColor });
    let result = "";
    for (const line of markdown.split(/(?<=\n)/)) result += stream.push(line);
    result += stream.finish();
    expect(result.trimEnd().replace(/\n{2,}/g, "\n")).toBe(
      renderNoColor(markdown)
        .trimEnd()
        .replace(/\n{2,}/g, "\n"),
    );
  });
});

it("keeps ordinary four-space code literal", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const result = stream.finish("before\n\n    **literal**\n    # heading\n");
  expect(result).toContain("**literal**");
  expect(result).toContain("# heading");
});

it.each([
  "- item\n  continued text\n    ```js\n    const x = 1;\n    ```\n",
  "- item\n\t~~~js\n\tcode\n\t~~~\n\n## After\n",
])("keeps child fences after continuation text and tab indentation: %j", (markdown) => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  let result = "";
  for (const line of markdown.split(/(?<=\n)/)) result += stream.push(line);
  if (markdown.includes("After")) expect(result).toContain("After");
  result += stream.finish();
  expect(result.trimEnd().replace(/\n{2,}/g, "\n")).toBe(
    renderNoColor(markdown)
      .trimEnd()
      .replace(/\n{2,}/g, "\n"),
  );
});

it.each([
  "- item\n    ```js\n    first\n    ```\n\n    ```js\n    second\n    ```\n\nafter\n",
  "| Col |\n:---:\nvalue\n",
])("preserves list and paragraph context: %j", (markdown) => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const result = stream.finish(markdown);
  expect(result.trimEnd().replace(/\n{2,}/g, "\n")).toBe(
    renderNoColor(markdown)
      .trimEnd()
      .replace(/\n{2,}/g, "\n"),
  );
});

it("keeps indented paragraph continuation as prose without delaying ordinary lines", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  expect(stream.push("Intro\n")).toBe("Intro\n");
  expect(stream.push("    **important**\n")).toBe("important\n");
  expect(stream.finish()).toBe("");
});

it.each([
  "- Parent\n  - Child\n    ```js\n    code\n    ```\n\nafter\n",
  "- Item\n\n      ```\n      literal\n      ```\n\n  more\n\nafter\n",
])("retains the full list item context: %j", (markdown) => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  expect(
    stream
      .finish(markdown)
      .trimEnd()
      .replace(/\n{2,}/g, "\n"),
  ).toBe(
    renderNoColor(markdown)
      .trimEnd()
      .replace(/\n{2,}/g, "\n"),
  );
});

it.each(["# Example", "> quote", "1. numbered", "***"])(
  "keeps indented paragraph marker literal: %s",
  (text) => {
    const stream = createMarkdownStreamer({ render: renderNoColor });
    stream.push("Intro\n");
    expect(stream.push(`    ${text}\n`)).toBe(`${text}\n`);
  },
);

it("resolves a held header before an indented paragraph continuation", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  expect(stream.finish("Intro\nA | B\n    **important**\n")).toBe("Intro\nA | B\nimportant\n");
});

it.each(["- Run this\nusing the default settings\n  ```sh\n  echo ok\n  ```\n"])(
  "uses parser list boundaries: %j",
  (markdown) => {
    const stream = createMarkdownStreamer({ render: renderNoColor });
    expect(
      stream
        .finish(markdown)
        .trimEnd()
        .replace(/\n{2,}/g, "\n"),
    ).toBe(
      renderNoColor(markdown)
        .trimEnd()
        .replace(/\n{2,}/g, "\n"),
    );
  },
);

it("emits a numbered paragraph continuation immediately", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  stream.push("The report was published in\n");
  expect(stream.push("2026. It covers the previous year.\n")).toBe(
    "2026. It covers the previous year.\n",
  );
});

it("ends a wide list before top-level indented code", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const result = stream.finish("100. Item\n\n    **literal**\n");
  expect(result).toContain("100. Item");
  expect(result).toContain("**literal**");
});

it("keeps mixed space and tab indented code literal", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const result = stream.finish("    echo first\n\t**literal**\n");
  expect(result).toContain("echo first");
  expect(result).toContain("**literal**");
});

it.each([
  ["preserve", "\n\n\n"],
  ["single", "\n\n"],
  ["tight", "\n"],
] as const)("preserves spacing after indented code in %s mode", (spacing, gap) => {
  const stream = createMarkdownStreamer({ render: renderNoColor, spacing });
  expect(stream.finish("    **literal**\n\n\n## After\n")).toContain(`**literal**${gap}After`);
});

it("streams a long lazy list paragraph without repeatedly parsing its prefix", () => {
  const stream = createMarkdownStreamer({ render: (markdown) => markdown });
  const markdown = "- first\n" + "continuation\n".repeat(10000);
  const started = performance.now();
  const result = stream.finish(markdown);
  expect(result).toContain("first\ncontinuation");
  expect(performance.now() - started).toBeLessThan(5000);
});

it("uses the original list indentation when testing a cached continuation", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const input = "100. Item\ncontinuation\n  ```\n  code\n```\nAfter\n";
  const result = stream.push(input);
  expect(result).toContain("After");
  expect(result + stream.finish()).toContain("code");
});

it("keeps whitespace-only indented-code separators outside the code", () => {
  const stream = createMarkdownStreamer({ render: (markdown) => markdown, spacing: "preserve" });
  expect(stream.finish("    echo\n \n## After\n")).toBe("```\necho\n```\n\n## After\n");
});

it("uses one-column padding for whitespace-only list marker tails", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const result = stream.push("-   \n   ```\n   echo ok\n   ```\n\nAfter\n");
  expect(result).toContain("After");
  expect(result + stream.finish()).not.toContain("```");
});

it("ends an empty list before a following top-level fence", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  const markdown = "-\n\n  ```\n**literal**\n```\n# After\n";
  const result = stream.push(markdown);
  expect(result).toContain("**literal**");
  expect(result).toContain("After");
  expect((result + stream.finish()).trim().replace(/\n+/g, "\n")).toBe(
    renderNoColor(markdown).trim().replace(/\n+/g, "\n"),
  );
});

it("bounds parsing work for many fences in one list item", () => {
  const original = marked.lexer;
  let parsedBytes = 0;
  const lexer = vi.spyOn(marked, "lexer").mockImplementation((source, options) => {
    parsedBytes += source.length;
    return original(source, options);
  });
  const markdown = "- examples\n" + "  ```\n  example\n  ```\n\n".repeat(1000);
  try {
    createMarkdownStreamer({ render: (source) => source }).finish(markdown);
    expect(parsedBytes).toBeLessThan(markdown.length * 10);
  } finally {
    lexer.mockRestore();
  }
});

it("bounds parsing work when a streamed table has a long header", () => {
  const original = marked.lexer;
  let parsedBytes = 0;
  const lexer = vi.spyOn(marked, "lexer").mockImplementation((source, options) => {
    parsedBytes += source.length;
    return original(source, options);
  });
  const markdown = `| ${"long header ".repeat(1000)} |\n| - |\n` + "row\n".repeat(1000);
  try {
    createMarkdownStreamer({ render: (source) => source }).finish(markdown);
    expect(parsedBytes).toBeLessThan(markdown.length * 10);
  } finally {
    lexer.mockRestore();
  }
});

it("does not commit a table with mismatched header and delimiter counts", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  stream.push("| A | B |\n| --- |\n");
  expect(stream.push("Next\n")).toContain("Next");
});

it("bounds parsing work across paragraph breaks in a simple list", () => {
  const original = marked.lexer;
  let parsedBytes = 0;
  const lexer = vi.spyOn(marked, "lexer").mockImplementation((source, options) => {
    parsedBytes += source.length;
    return original(source, options);
  });
  const markdown = "- Item" + "\n\n  Paragraph text\nwrapped continuation".repeat(1000) + "\n";
  try {
    createMarkdownStreamer({ render: (source) => source }).finish(markdown);
    expect(parsedBytes).toBeLessThan(markdown.length * 10);
  } finally {
    lexer.mockRestore();
  }
});

it.each([
  "> Run this:\n>\n> ```sh\n> # install deps\n> pnpm i\n> ```\n\nafter\n",
  "> | a | b |\n> | - | - |\n> | 1 | 2 |\n\nafter\n",
  "> - one\n>   - two\n> - three\n\nafter\n",
  "> ```\n> code\nafter the fence\n",
])("streams a blockquote the same way render does: %j", (markdown) => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  let streamed = "";
  for (const char of markdown) streamed += stream.push(char);
  streamed += stream.finish();
  expect(streamed.trimEnd().replace(/\n{2,}/g, "\n")).toBe(
    renderNoColor(markdown)
      .trimEnd()
      .replace(/\n{2,}/g, "\n"),
  );
});

it("ends a streamed blockquote at a line without the quote marker", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  expect(stream.push("> quoted\n")).toBe("");
  const out = stream.push("not quoted\n");
  expect(out).toBe(`${renderNoColor("> quoted").trimEnd()}\nnot quoted\n`);
});

it("holds a blockquote until the line after it", () => {
  const stream = createMarkdownStreamer({ render: renderNoColor });
  expect(stream.push("> ```sh\n> # install deps\n> ```\n")).toBe("");
  const out = stream.push("after\n");
  expect(out).toContain("# install deps");
  expect(out).toContain("after");
});

it.each([
  "> examples\n>\n> ```\n" + "> example\n".repeat(1000) + "> ```\n\nafter\n",
  "> intro\nlazy continuation\n".repeat(1000) + "\nafter\n",
])("bounds parsing work for a long blockquote: %#", (markdown) => {
  const original = marked.lexer;
  let parsedBytes = 0;
  const lexer = vi.spyOn(marked, "lexer").mockImplementation((source, options) => {
    parsedBytes += source.length;
    return original(source, options);
  });
  try {
    createMarkdownStreamer({ render: (source) => source }).finish(markdown);
    expect(parsedBytes).toBeLessThan(markdown.length * 10);
  } finally {
    lexer.mockRestore();
  }
});
