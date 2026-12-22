import stripAnsi from "strip-ansi";
import { describe, expect, it, vi } from "vitest";
import { render, strip } from "../src/index.ts";

const noColor = { color: false, hyperlinks: false, wrap: true, width: 40 };

describe("code blocks", () => {
  it.each([40, 80])("does not split flag emojis when wrapping code at width %i", (width) => {
    const flag = "\u{1F1FA}\u{1F1F8}";
    const markdown = "```\n" + flag.repeat(100) + "\n```";
    const lines = strip(markdown, { ...noColor, width })
      .trimEnd()
      .split("\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe(flag.repeat(100));
    const colored = render("```js\n" + "const value = 1; ".repeat(30) + "\n```", {
      color: true,
      wrap: true,
      width,
      codeBox: false,
    });
    expect(stripAnsi(colored)).toContain("const value = 1;");
    expect(stripAnsi(colored)).not.toMatch(/\[[0-9;]*m/);
    for (const line of colored.split("\n")) {
      expect(line.endsWith("\u001B")).toBe(false);
    }
    for (let index = 0; index < lines.length - 1; index += 1) {
      const line = lines[index] ?? "";
      const next = lines[index + 1] ?? "";
      expect(line.endsWith("\u{1F1FA}") && next.startsWith("\u{1F1F8}")).toBe(false);
    }
  });

  it("keeps a raw OSC hyperlink and an SGR span whole when code wraps", () => {
    const open = "\u001b]8;;x\u0007";
    const close = "\u001b]8;;\u0007";
    const sgr = "\u001b[31m";
    const reset = "\u001b[0m";
    const markdown =
      "```\n" + `${open}abcdef${close}\n` + `123456${sgr}789012WXYZ${reset}\n` + "```";
    const options = {
      width: 12,
      codeBox: false,
      color: true,
      hyperlinks: false,
      wrap: true,
      codeWrap: true,
      highlighter: (code: string) => code,
    };
    const lines = render(markdown, options).trimEnd().split("\n");
    expect(lines[0]).toBe(`${open}abcdef${close}`);
    expect(lines[1]).toBe(`123456${sgr}789012`);
    expect(lines[2]).toBe(`WXYZ${reset}`);
    expect(
      strip(markdown, { ...options, color: false })
        .trimEnd()
        .split("\n"),
    ).toEqual(["abcdef", "123456789012", "WXYZ"]);
  });

  it("wraps code lines when codeWrap is enabled (default)", () => {
    const md = "```\n0123456789ABCDEFG\n```";
    const out = strip(md, { ...noColor, width: 12, codeBox: false });
    const firstLine = out.split("\n")[0];
    expect(firstLine.length).toBeLessThanOrEqual(12);
    expect(out).toContain("0123456789");
  });

  it("allows overflow when codeWrap is false", () => {
    const md = "```\n0123456789ABCDEFG\n```";
    const out = strip(md, {
      ...noColor,
      width: 10,
      codeWrap: false,
      codeBox: false,
    });
    const firstLine = out.split("\n")[0];
    expect(firstLine.length).toBeGreaterThan(15);
  });

  it("boxes a very wide code line without overflowing the stack", () => {
    const md = "```js\n" + "a".repeat(150_000) + "\nb\n```";
    expect(() =>
      render(md, {
        color: false,
        hyperlinks: false,
        codeBox: true,
        codeWrap: true,
        width: 1,
      }),
    ).not.toThrow();
  });

  it("respects codeBox=false with gutter", () => {
    const md = "```\nline1\nline2\n```";
    const out = render(md, {
      color: true,
      codeBox: false,
      codeGutter: true,
      wrap: false,
    });
    const plain = stripAnsi(out);
    expect(plain).toMatch(/^1\s+line1/m);
    expect(plain).toMatch(/^2\s+line2/m);
  });

  it("formats gutter width for multi-digit lines", () => {
    const md = `\`\`\`
${Array.from({ length: 12 }, (_, i) => `l${i + 1}`).join("\n")}
\`\`\``;
    const out = render(md, { color: true, codeGutter: true, wrap: false });
    expect(stripAnsi(out)).toContain("12 ");
  });

  it("renders language label in code box header (multi-line only)", () => {
    const md = "```bash\nthis line is definitely longer than the label\nand still flows\n```";
    const out = render(md, { color: true, wrap: false });
    const firstLineRaw = out.split("\n")[0];
    const bodyLine = out.split("\n")[1];
    const bottomLine = out.split("\n")[out.split("\n").length - 3];
    const firstLine = stripAnsi(firstLineRaw);
    expect(firstLine.startsWith("┌")).toBe(true);
    expect(firstLine).toContain("[bash]");
    expect(firstLine).toMatch(/┌ \[bash]─+┐/);
    // Header width should match body/bottom widths
    expect(firstLine.length).toBe(stripAnsi(bodyLine).length);
    expect(firstLine.length).toBe(stripAnsi(bottomLine).length);
    // Borders should be dimmed (SGR 2)
    expect(firstLineRaw).toContain("\u001B[2m");
    expect(bottomLine).toContain("\u001B[2m");
  });

  it("omits label when language is absent", () => {
    const md = "```\nfoo\nbar\n```";
    const out = render(md, { color: false, wrap: false });
    const firstLine = out.split("\n")[0];
    expect(firstLine.startsWith("┌")).toBe(true);
    expect(firstLine).not.toContain("[");
  });

  it("keeps header width when label is long", () => {
    const md = "```superlonglanguageid\nfoo\nbar\n```";
    const out = render(md, { color: false, wrap: false });
    const lines = out.split("\n");
    const top = lines[0];
    const body = lines[1];
    // Header should be wider or equal to body content
    expect(top.length).toBeGreaterThanOrEqual(body.length - 2 /* box padding */);
    expect(top).toContain("[superlonglanguageid]");
  });

  it("does not emit blank line before boxed code", () => {
    const md = "```bash\nfoo\nbar\n```";
    const out = render(md, { color: false, wrap: false });
    expect(out.startsWith("┌")).toBe(true);
  });

  it("keeps reference-style continuations out of code boxes", () => {
    const md = `[1]: https://example.com/icon "\n\t Icon Composer Notes \n\t\n"`;
    const out = render(md, { color: false, wrap: true });
    expect(out).not.toContain("┌"); // no boxed code
    expect(out).toContain(`[1]: https://example.com/icon "`);
    expect(out).toContain("Icon Composer Notes");
  });

  it("separates definitions with a blank line footer-style", () => {
    const md = `Body line.\n[1]: https://example.com "Title"\nNext.`;
    const out = render(md, { color: false, wrap: true });
    const lines = out.split("\n");
    expect(lines[0]).toBe("Body line.");
    expect(lines[1]).toBe(""); // blank line before definition
    expect(lines[2]).toBe('[1]: https://example.com "Title"');
    expect(lines[3]).toBe("Next.");
    expect(lines[4]).toBe(""); // final newline
  });

  it("renders definitions without titles and decodes title references", () => {
    expect(render("[foo]: https://example.com", { color: false }).trim()).toBe(
      "[foo]: https://example.com",
    );
    expect(render('[foo]: https://example.com "A &amp; B"', { color: false }).trim()).toBe(
      '[foo]: https://example.com "A & B"',
    );
  });

  it("collapses lists of code blocks into a single block", () => {
    const md = "- ```\n  first\n  ```\n- ```\n  second\n  ```";
    const out = render(md, { color: false, wrap: false });
    const boxes = (out.match(/┌/g) ?? []).length;
    expect(boxes).toBe(1);
    expect(out).toContain("first");
    expect(out).toContain("second");
  });

  it("merges compatible fenced blocks on both sides of a code-only list", () => {
    const md =
      "```txt\nbefore\n```\n\n- ```txt\n  first\n  ```\n- ```txt\n  second\n  ```\n\n```txt\nafter\n```";
    const out = render(md, { color: false, wrap: false });
    expect((out.match(/┌/g) ?? []).length).toBe(1);
    expect(out).toMatch(/before[\s\S]*first[\s\S]*second[\s\S]*after/);
  });

  it("keeps incompatible languages separate when flattening code-only lists", () => {
    const md =
      "```js\nbefore\nsecond line\n```\n\n- ```txt\n  first\n  ```\n- ```txt\n  second\n  ```";
    const out = render(md, { color: false, wrap: false });
    expect((out.match(/┌/g) ?? []).length).toBe(2);
    expect(out).toContain("[js]");
    expect(out).toContain("[txt]");
  });

  it("tags unfenced diffs and skips wrapping them", () => {
    const md =
      "```\n--- a/foo\n+++ b/foo\n@@ -1 +1 @@\n- a very very very very long line\n+ another very very very very long line\n```";
    const out = render(md, { color: false, wrap: true, width: 20 });
    expect(out).toContain("[diff]");
    const minusLine = out.split("\n").find((l) => l.includes("very very very very long line"));
    expect(minusLine?.length).toBeGreaterThan(30);
  });

  it("renders single-line code blocks without a box", () => {
    const md = "```\nsolo\n```";
    const out = render(md, { color: false, wrap: false });
    expect(out.startsWith("┌")).toBe(false);
    expect(out.trim()).toBe("solo");
  });

  it("does not add an empty row for the trailing newline of indented code", () => {
    const out = render("Install it:\n\n    npm install markdansi\n", { color: false, wrap: false });
    expect(out).toBe("Install it:\nnpm install markdansi\n\n");
  });

  it("keeps one row for one blank line at the end of a fence", () => {
    const out = render("```\na\nb\n\n```", { color: false, wrap: false });
    expect(out).toBe(
      "\u250c \u2500 \u2510\n\u2502 a \u2502\n\u2502 b \u2502\n\u2502   \u2502\n\u2514\u2500\u2500\u2500\u2518\n\n",
    );
  });
});

it("wraps printable ASCII code without requiring ICU segmentation", () => {
  const segment = vi.spyOn(Intl.Segmenter.prototype, "segment").mockImplementation(() => {
    throw new Error("ICU break iterator unavailable");
  });
  try {
    const output = render("```\n" + "x".repeat(100) + "\n```", {
      color: false,
      width: 20,
      wrap: true,
      codeBox: false,
    });
    expect(output.replace(/\n/g, "")).toBe("x".repeat(100));
  } finally {
    segment.mockRestore();
  }
});

it("keeps a grapheme together when ANSI style changes inside it", () => {
  const flag = "\u{1F1FA}\u001b[31m\u{1F1F8}\u001b[0m";
  const output = render("```\n" + "x".repeat(10) + flag + "X\n```", {
    color: true,
    width: 12,
    wrap: true,
    codeBox: false,
  });
  const lines = stripAnsi(output).trim().split("\n");
  expect(lines).toEqual(["x".repeat(10) + "\u{1F1FA}\u{1F1F8}", "X"]);
});
