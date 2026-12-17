import { SparkInline } from "./SparkInline";
import type { LinkTable } from "./sparkInlineLinks";
import type { Block } from "./sparkMarkdown";

/**
 * An answer's blocks as elements: paragraphs, lists and bold lines for
 * headings (the panel has no heading outline, so a heading is not an h-tag).
 * It takes data and not text, so there is no path from a string to markup.
 */
export function SparkRichText({
  blocks,
  table,
}: {
  blocks: Block[];
  table: LinkTable;
}) {
  return blocks.map((block, index) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={index}>
            <SparkInline nodes={block.children} table={table} />
          </p>
        );
      case "heading":
        return (
          <p key={index} className="font-medium text-foreground">
            <SparkInline nodes={block.children} table={table} />
          </p>
        );
      case "list": {
        const List = block.ordered ? "ol" : "ul";
        return (
          <List
            key={index}
            className={`spark-list ${block.ordered ? "list-decimal" : "list-disc"}`}
          >
            {block.items.map((item, at) => (
              <li key={at}>
                <SparkInline nodes={item} table={table} />
              </li>
            ))}
          </List>
        );
      }
    }
  });
}
