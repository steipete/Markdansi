export type Link = { type: "link"; url: string; children: InlineNode[] };

export type InlineNode =
  | { type: "text" | "inlineCode" | "html"; value: string }
  | { type: "emphasis" | "strong" | "delete"; children: InlineNode[] }
  | Link
  | { type: "break" };

export type Paragraph = { type: "paragraph"; children: InlineNode[] };
export type Heading = { type: "heading"; children: InlineNode[] };
export type Blockquote = { type: "blockquote"; children: BlockNode[] };
export type Code = { type: "code"; value: string; lang: string | undefined };
export type Definition = { type: "definition"; identifier: string; url: string; title: string };

export type List = {
  type: "list";
  ordered: boolean;
  start: number;
  spread: boolean;
  children: ListItem[];
};

export type ListItem = {
  checked: boolean | null;
  children: BlockNode[];
};

export type Table = {
  type: "table";
  align: Array<"left" | "right" | "center" | null>;
  rows: InlineNode[][][];
};

export type BlockNode =
  | Paragraph
  | Heading
  | { type: "thematicBreak" }
  | Blockquote
  | List
  | Code
  | Table
  | Definition;
