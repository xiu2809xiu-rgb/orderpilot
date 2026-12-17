import {
  AS_OF,
  createSyntheticDataset,
  type SyntheticDataset,
} from "@orderpilot/synthetic-data";
import {
  DEMO_FILES,
  renderDemoFile,
  type DemoFile,
  type GroundTruth,
} from "./demo.js";
import { layoutForCustomer } from "./facts-data.js";
import { PO_LAYOUTS, type PoLayout } from "./model.js";

/**
 * How many hold-out POs each layout gets. The accuracy harness (ADR 0093) asserts
 * this exact count per layout, so a folder that came out short fails its gate.
 */
export const HOLDOUT_PER_LAYOUT = 10;

/** The stem of a hold-out file, which is its file name without the extension. */
export const holdoutStem = (layout: PoLayout, orderNo: string): string =>
  `holdout-po-${layout}-${orderNo.toLowerCase()}`;

/**
 * The orders whose customer PO is a hold-out document: for each layout, the
 * lowest SO numbers that no demo file already uses. The rule is fixed, so a
 * run on any day picks the same orders. A hold-out PO is a text PO from the
 * same four templates as the demo files, so it is not independent of them: it
 * only stops five documents from being the whole evidence.
 */
export function pickHoldout(
  dataset: SyntheticDataset,
  perLayout: number = HOLDOUT_PER_LAYOUT,
): DemoFile[] {
  const demoOrders = new Set(DEMO_FILES.map((f) => f.orderNo));
  const orders = [...dataset.orders]
    .filter((o) => !demoOrders.has(o.header.no))
    .sort((a, b) => a.header.no.localeCompare(b.header.no));
  return PO_LAYOUTS.flatMap((layout) =>
    orders
      .filter((o) => layoutForCustomer(o.header.sellToCustomerNo) === layout)
      .slice(0, perLayout)
      .map((o): DemoFile => ({
        stem: holdoutStem(layout, o.header.no),
        orderNo: o.header.no,
        kind: "CUSTOMER_PO",
        scanned: false,
        purpose: "A hold-out PO for the extraction accuracy harness.",
      })),
  );
}

export interface HoldoutFile {
  name: string;
  bytes: Uint8Array;
}

/** The PDFs of the hold-out and the ground truth beside each, made on the demo's reference date. */
export async function generateHoldoutFiles(
  perLayout: number = HOLDOUT_PER_LAYOUT,
): Promise<HoldoutFile[]> {
  const dataset = createSyntheticDataset({ referenceDate: AS_OF });
  const files: HoldoutFile[] = [];
  for (const file of pickHoldout(dataset, perLayout)) {
    const { pdf, truth } = await renderDemoFile(file, dataset);
    const json: GroundTruth = truth;
    files.push(
      { name: `${file.stem}.pdf`, bytes: pdf },
      {
        name: `${file.stem}.json`,
        bytes: new TextEncoder().encode(`${JSON.stringify(json, null, 2)}\n`),
      },
    );
  }
  return files;
}
