/**
 * The small markdown that Spark's answers may use, read into plain data. It has
 * no HTML path at all: the result is only text, and the renderer turns it into
 * React text nodes. Anything outside the subset stays literal text, so a half
 * written or hostile answer is never an error and never a link.
 *
 * The subset: paragraphs (a newline inside one is a line break), bullet lists
 * ("- " or "* "), numbered lists ("1. "), headings ("#" to "######", drawn as a
 * bold line), **bold**, *italic*, _italic_ (at word boundaries only) and `code`.
 * No regular expression here is built from a string, and the inline scan is
 * linear: a marker that cannot close is left behind as text, never searched
 * for again from every later opener.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "break" };

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] };

/**
 * How many emphasis marks may wait open at once. Nesting of the result cannot
 * be deeper, so the walkers below (and the renderer) recurse a few levels at
 * most, whatever a model writes. A mark past it stays literal text.
 */
export const MAX_NESTING = 8;

type Marker = "**" | "*" | "_";
/** A marker that has been read and is waiting to find its partner. */
interface Mark {
  type: "mark";
  marker: Marker;
  /** Where it sits in the nodes read so far: only the tail is ever cut, so it stays true. */
  at: number;
}
type Node = Inline | Mark;

const isSpace = (char: string | undefined): boolean =>
  char === undefined || /\s/u.test(char);
const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && /[\p{L}\p{N}_]/u.test(char);

function textOf(nodes: Node[], from: number): Inline[] {
  const out: Inline[] = [];
  const push = (text: string) => {
    const last = out[out.length - 1];
    if (last?.type === "text") last.text += text;
    else out.push({ type: "text", text });
  };
  for (let i = from; i < nodes.length; i++) {
    const node = nodes[i];
    if (node === undefined) continue;
    if (node.type === "mark") push(node.marker);
    else if (node.type === "text") push(node.text);
    else out.push(node);
  }
  return out;
}

/** Reads one run of text (newlines are line breaks) into inline nodes. */
export function parseInline(source: string): Inline[] {
  const nodes: Node[] = [];
  const open: Mark[] = [];
  const openCount: Record<Marker, number> = { "**": 0, "*": 0, _: 0 };
  let plain = "";
  let noMoreBackticks = false;
  const flush = () => {
    if (plain !== "") nodes.push({ type: "text", text: plain });
    plain = "";
  };

  const delimiter = (marker: Marker, at: number, length: number) => {
    const before = source[at - 1];
    const after = source[at + length];
    // `_` is a mark only at the edge of a word, so snake_case_id stays whole.
    const edgeOpen = marker !== "_" || !isWordChar(before);
    const edgeClose = marker !== "_" || !isWordChar(after);
    const canClose = !isSpace(before) && edgeClose && openCount[marker] > 0;
    const canOpen = !isSpace(after) && edgeOpen && open.length < MAX_NESTING;
    flush();
    if (canClose) {
      // The opener nearest to this marker; whatever opened after it never closed.
      let index = open.length - 1;
      while (index >= 0 && open[index]?.marker !== marker) index--;
      const opener = open[index];
      // Nothing between the two markers is not emphasis: "****" stays text.
      if (opener && opener.at < nodes.length - 1) {
        const children = textOf(nodes.splice(opener.at + 1), 0);
        nodes.pop();
        for (const dropped of open.splice(index)) openCount[dropped.marker]--;
        nodes.push({ type: marker === "**" ? "strong" : "em", children });
        return;
      }
    }
    const mark: Mark = { type: "mark", marker, at: nodes.length };
    nodes.push(mark);
    if (canOpen) {
      open.push(mark);
      openCount[marker]++;
    }
  };

  let i = 0;
  while (i < source.length) {
    const char = source.charAt(i);
    if (char === "\n") {
      flush();
      nodes.push({ type: "break" });
      i++;
    } else if (char === "`" && source.startsWith("```", i)) {
      // A fence is not in the subset: its backticks stay as typed.
      let end = i;
      while (source[end] === "`") end++;
      plain += source.slice(i, end);
      i = end;
    } else if (char === "`" && !noMoreBackticks) {
      const end = source.indexOf("`", i + 1);
      if (end === -1) {
        noMoreBackticks = true;
        plain += char;
        i++;
      } else if (end === i + 1) {
        plain += "``";
        i += 2;
      } else {
        flush();
        nodes.push({ type: "code", text: source.slice(i + 1, end) });
        i = end + 1;
      }
    } else if (char === "*") {
      // In "***" a single star closes the italic that opened last, then "**" the bold.
      const innermost = open[open.length - 1]?.marker;
      const length =
        source[i + 1] === "*" && !(source[i + 2] === "*" && innermost === "*")
          ? 2
          : 1;
      delimiter(length === 2 ? "**" : "*", i, length);
      i += length;
    } else if (char === "_") {
      delimiter("_", i, 1);
      i++;
    } else {
      plain += char;
      i++;
    }
  }
  flush();
  return textOf(nodes, 0);
}

const BULLET = /^\s*[-*] +(\S.*)$/u;
const NUMBER = /^\s*\d{1,3}[.)] +(\S.*)$/u;
const HEADING = /^#{1,6} +(\S.*)$/u;

/** Whether the next line with anything on it, after `at`, is a numbered item. */
function numberFollows(lines: string[], at: number): boolean {
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() !== "") return NUMBER.test(line);
  }
  return false;
}

/** Reads an answer's text into blocks. Pure, and never throws. */
export function parseSparkText(text: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const open: { list: { ordered: boolean; items: string[][] } | null } = {
    list: null,
  };
  const endParagraph = () => {
    if (lines.length === 0) return;
    blocks.push({
      type: "paragraph",
      children: parseInline(lines.join("\n")),
    });
    lines = [];
  };
  const endList = () => {
    const list = open.list;
    if (!list) return;
    blocks.push({
      type: "list",
      ordered: list.ordered,
      items: list.items.map((item) => parseInline(item.join("\n"))),
    });
    open.list = null;
  };
  const all = text.replace(/\r\n?/gu, "\n").split("\n");
  for (const [at, line] of all.entries()) {
    const bullet = BULLET.exec(line);
    const number = bullet ? null : NUMBER.exec(line);
    const item = bullet ?? number;
    if (line.trim() === "") {
      endParagraph();
      // A loose numbered list (a blank line between items) is still one list.
      if (!(open.list?.ordered && numberFollows(all, at))) endList();
    } else if (item?.[1] !== undefined) {
      endParagraph();
      const ordered = number !== null;
      if (open.list?.ordered !== ordered) endList();
      open.list ??= { ordered, items: [] };
      open.list.items.push([item[1]]);
    } else if (HEADING.test(line)) {
      endParagraph();
      endList();
      const heading = HEADING.exec(line)?.[1] ?? line;
      blocks.push({ type: "heading", children: parseInline(heading) });
    } else if (open.list) {
      // A line that is no marker carries on the item it follows.
      open.list.items[open.list.items.length - 1]?.push(line.trim());
    } else {
      lines.push(line);
    }
  }
  endParagraph();
  endList();
  return blocks;
}

const WORD = /\S+/gu;

function wordsIn(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

function countInline(nodes: Inline[]): number {
  let total = 0;
  for (const node of nodes) {
    if (node.type === "text" || node.type === "code") {
      total += wordsIn(node.text);
    } else if (node.type !== "break") {
      total += countInline(node.children);
    }
  }
  return total;
}

/** The words of an answer, in the unit its writing in counts: a run of non-space characters in a text. */
export function countWords(blocks: Block[]): number {
  let total = 0;
  for (const block of blocks) {
    if (block.type === "list") {
      for (const item of block.items) total += countInline(item);
    } else {
      total += countInline(block.children);
    }
  }
  return total;
}

/** The first `budget` words of a text, with the spaces between them. */
function firstWords(text: string, budget: number): string {
  let end = 0;
  let seen = 0;
  for (const match of text.matchAll(WORD)) {
    if (seen === budget) break;
    seen++;
    end = match.index + match[0].length;
  }
  return text.slice(0, end);
}

function takeInline(
  nodes: Inline[],
  budget: number,
): { nodes: Inline[]; used: number } {
  const out: Inline[] = [];
  let used = 0;
  for (const node of nodes) {
    if (used >= budget) break;
    if (node.type === "break") {
      out.push(node);
    } else if (node.type === "text" || node.type === "code") {
      const words = wordsIn(node.text);
      if (words <= budget - used) {
        out.push(node);
        used += words;
      } else {
        out.push({ ...node, text: firstWords(node.text, budget - used) });
        used = budget;
      }
    } else {
      const inner = takeInline(node.children, budget - used);
      if (inner.used > 0) out.push({ ...node, children: inner.nodes });
      used += inner.used;
    }
  }
  return { nodes: out, used };
}

/**
 * What of the blocks shows after `budget` words. A block, or a list item, with
 * no word yet is not there at all, so no empty bullet shows before its words.
 */
export function takeWords(blocks: Block[], budget: number): Block[] {
  const out: Block[] = [];
  let left = budget;
  for (const block of blocks) {
    if (left <= 0) break;
    if (block.type === "list") {
      const items: Inline[][] = [];
      for (const item of block.items) {
        if (left <= 0) break;
        const taken = takeInline(item, left);
        if (taken.used === 0) continue;
        items.push(taken.nodes);
        left -= taken.used;
      }
      if (items.length > 0) out.push({ ...block, items });
    } else {
      const taken = takeInline(block.children, left);
      if (taken.used === 0) continue;
      out.push({ ...block, children: taken.nodes });
      left -= taken.used;
    }
  }
  return out;
}

function plainInline(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.text;
      if (node.type === "break") return " ";
      return plainInline(node.children);
    })
    .join("");
}

/**
 * The answer without its marks, for a screen reader. Items of a list are
 * joined with a full stop, so three bullets are not heard as one run-on line.
 */
export function plainTextOf(blocks: Block[]): string {
  return blocks
    .map((block) => {
      if (block.type !== "list") return plainInline(block.children).trim();
      let said = "";
      for (const item of block.items) {
        const words = plainInline(item).trim();
        said +=
          said === ""
            ? words
            : /[.!?:;,]$/u.test(said)
              ? ` ${words}`
              : `. ${words}`;
      }
      return said;
    })
    .filter((part) => part !== "")
    .join(" ");
}
