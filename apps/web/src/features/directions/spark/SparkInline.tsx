import { Fragment } from "react";
import { SparkLink } from "./SparkLink";
import { linkIds, type LinkTable } from "./sparkInlineLinks";
import type { Inline } from "./sparkMarkdown";

const LINK =
  "spark-id-link text-foreground underline decoration-primary underline-offset-2 hover:decoration-2";

/** A text with the record numbers Spark's sources vouch for made into links. */
function Linked({
  text,
  table,
  mono,
}: {
  text: string;
  table: LinkTable;
  mono: boolean;
}) {
  return linkIds(text, table).map((piece, index) =>
    typeof piece === "string" ? (
      <Fragment key={index}>{piece}</Fragment>
    ) : (
      <SparkLink
        key={index}
        to={piece.to}
        className={mono ? `${LINK} font-mono` : LINK}
      >
        {piece.id}
      </SparkLink>
    ),
  );
}

/**
 * Inline nodes as React elements. Every string goes in as a text node, so
 * nothing the model wrote can become markup, and the only links are the ones
 * `linkIds` makes from the table.
 */
export function SparkInline({
  nodes,
  table,
}: {
  nodes: Inline[];
  table: LinkTable;
}) {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return (
          <Linked key={index} text={node.text} table={table} mono={false} />
        );
      case "code":
        return (
          <code key={index} className="spark-code fs-12 font-mono">
            <Linked text={node.text} table={table} mono />
          </code>
        );
      case "strong":
        return (
          <strong key={index} className="font-semibold text-foreground">
            <SparkInline nodes={node.children} table={table} />
          </strong>
        );
      case "em":
        return (
          <em key={index}>
            <SparkInline nodes={node.children} table={table} />
          </em>
        );
      case "break":
        return <br key={index} />;
    }
  });
}
