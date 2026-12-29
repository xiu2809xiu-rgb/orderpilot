import type { ReactNode } from "react";
import { BlockLines } from "@/components/common/BlockLines";
import type { Fit } from "./orderFit";

/** The number, which is a link of 44 px for a finger. */
const NUMBER = "h-5 w-16 pointer-coarse:my-3";

/**
 * What stands for the cells of more than one line while the orders are on
 * their way: as many lines as a usual row has at this width, so that the rows
 * that come are about as high as their blocks. On a phone the customer and the
 * stage stand under the number too, as they do in a row.
 */
export function orderBlocks(fit: Fit): Record<"orderNo" | "step", ReactNode> {
  const facts =
    fit === "dots" || fit === "full"
      ? ["h-4 w-24", "h-4 w-24"]
      : fit === "tiny"
        ? ["h-4 w-44", "h-4 w-48", "h-4 w-32 md:hidden", "h-5 w-40 md:hidden"]
        : ["h-4 w-24", "h-4 w-24", "h-4 w-20", "h-4 w-20"];
  return {
    orderNo: <BlockLines lines={[NUMBER, ...facts]} />,
    step: (
      <BlockLines
        lines={[
          ...(fit === "dots" ? ["h-2.5 w-24"] : []),
          "h-4 w-40",
          "h-5.5 w-18 rounded-(--radius-pill)",
        ]}
      />
    ),
  };
}
