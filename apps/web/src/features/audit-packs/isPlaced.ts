import type { SalesOrderRow } from "@orderpilot/shared";

/** A draft and a void order have no papers to pack, and the server makes no pack of either. */
export function isPlaced({
  captureState,
}: Pick<SalesOrderRow, "captureState">): boolean {
  return captureState === null || captureState === "submitted";
}
