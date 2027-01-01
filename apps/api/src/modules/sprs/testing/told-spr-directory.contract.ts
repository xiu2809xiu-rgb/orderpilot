import type { DatasetSource } from "../../../common/synthetic-source.js";
import { SprDirectory } from "../directory/spr-directory.js";
import { SprStandings } from "../directory/spr-standings.js";
import type { CoveredOrder } from "../domain/sample-standing.js";

/**
 * The SPR directory for a unit test, over a workflow that is only told where
 * the orders of the samples stand, and which of them have their vendor PO
 * placed. With none told, every sample is where the data set has it. `asked`
 * holds every question about the orders, `askedPlaced` every one about the POs.
 */
export function toldSprDirectory(
  dataset: DatasetSource,
  orders: Readonly<Record<string, CoveredOrder>> = {},
  placed: readonly string[] = [],
): {
  readonly directory: SprDirectory;
  readonly asked: string[][];
  readonly askedPlaced: string[][];
} {
  const asked: string[][] = [];
  const askedPlaced: string[][] = [];
  const workflow = {
    statusOfMany: (orderNos: readonly string[]) => {
      asked.push([...orderNos]);
      return Promise.resolve(
        new Map(
          orderNos.flatMap((no) => {
            const order = orders[no];
            return order ? [[no, order] as const] : [];
          }),
        ),
      );
    },
    withVendorPoPlaced: (orderNos: readonly string[]) => {
      askedPlaced.push([...orderNos]);
      return Promise.resolve(
        new Set(orderNos.filter((no) => placed.includes(no))),
      );
    },
  };
  return {
    directory: new SprDirectory(dataset, new SprStandings(workflow)),
    asked,
    askedPlaced,
  };
}
