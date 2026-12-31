import type { DatasetSource } from "../../../common/synthetic-source.js";
import { SprDirectory } from "../directory/spr-directory.js";
import { SprStandings } from "../directory/spr-standings.js";
import type { CoveredOrder } from "../domain/sample-standing.js";

/**
 * The SPR directory for a unit test, over a workflow that is only told where
 * the orders of the samples stand. With none told, every sample is where the
 * data set has it. `asked` holds every question the workflow was put.
 */
export function toldSprDirectory(
  dataset: DatasetSource,
  orders: Readonly<Record<string, CoveredOrder>> = {},
): { readonly directory: SprDirectory; readonly asked: string[][] } {
  const asked: string[][] = [];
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
  };
  return {
    directory: new SprDirectory(dataset, new SprStandings(workflow)),
    asked,
  };
}
