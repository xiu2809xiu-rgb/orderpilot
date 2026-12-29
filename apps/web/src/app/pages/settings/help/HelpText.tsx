import { helpParts } from "@orderpilot/shared";
import { Fragment } from "react";

/** A sentence of the help guide. The names of things on the screen stand out. */
export function HelpText({ children }: { children: string }) {
  return helpParts(children).map(({ text, name }, index) =>
    name ? (
      <strong key={index} className="font-semibold text-foreground">
        {text}
      </strong>
    ) : (
      <Fragment key={index}>{text}</Fragment>
    ),
  );
}
