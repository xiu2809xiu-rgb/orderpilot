import type { ReactNode } from "react";
import { BlockLines } from "@/components/common/BlockLines";
import type { Fit } from "./orderFit";

/** The number, which is a link of 44 px for a finger. */
const NUMBER = "h-5 w-16 pointer-coarse:my-3";

/** A fact under the number. The next ones stand closer to it than it to the number. */
const FACT = "h-4 w-24";
const NEXT = "-mt-0.5 h-4 w-24";

const PILL = "h-6 w-18 rounded-(--radius-pill)";

/**
 * In a narrow window the word about the documents stands under the number too,
 * before the facts. On a phone it is beside the number, two facts share a line,
 * and the customer and the stage follow under them, as they do in a row.
 */
const NARROW = [
  "h-4.5 w-24 max-md:hidden",
  `${FACT} max-md:mt-1 max-md:w-44`,
  `${NEXT} max-md:w-48`,
  `${NEXT} max-md:hidden`,
  `${NEXT} max-md:hidden`,
  "mt-1 h-3.5 w-42 md:hidden",
  "mt-0.5 h-4.5 w-36 md:hidden",
  `${PILL} mt-0.5 md:hidden`,
];

/** The lines under the number, by how much of the table fits the window. */
const UNDER: Readonly<Record<Fit, readonly string[]>> = {
  dots: [FACT, NEXT],
  full: [FACT, NEXT],
  mid: [FACT, NEXT, NEXT, NEXT],
  small: NARROW,
  tiny: NARROW,
};

/**
 * What stands for the cells of more than one line while the orders are on
 * their way: the lines a usual row has at this width, each as high and as far
 * from the next one, so that most rows that come are as high as their blocks.
 */
export function orderBlocks(fit: Fit): Record<"orderNo" | "step", ReactNode> {
  return {
    orderNo: <BlockLines lines={[NUMBER, ...UNDER[fit]]} />,
    step: (
      <BlockLines
        lines={[
          ...(fit === "dots" ? ["mt-1.25 mb-1.5 h-2.5 w-24"] : []),
          "my-0.5 h-4 w-40",
          PILL,
        ]}
      />
    ),
  };
}
