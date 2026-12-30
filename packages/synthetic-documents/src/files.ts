import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import {
  DEMO_FILES,
  DEMO_REFERENCE_DATE,
  renderDemoFile,
  type GroundTruth,
} from "./demo.js";
import { DEMO_LABEL } from "./model.js";
import {
  VENDOR_PAPERS,
  renderVendorPaper,
  type VendorPaperTruth,
} from "./vendor-papers.js";

export interface GeneratedFile {
  /** The path inside the demo folder. */
  name: string;
  bytes: Uint8Array;
}

const KIND_NAMES = {
  CUSTOMER_PO: "Customer PO",
  PROFORMA_INVOICE: "Proforma invoice",
  PACKING_LIST: "Packing list",
  SALES_INVOICE: "Commercial invoice",
} as const;

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

function readme(
  truths: readonly GroundTruth[],
  vendorTruths: readonly VendorPaperTruth[],
): string {
  const rows = truths.map((t) => {
    const look = t.readable === "image" ? `${t.layout} (scan)` : t.layout;
    const stem = t.file.replace(/\.pdf$/, "");
    return `| \`${t.file}\` | ${KIND_NAMES[t.documentType]} ${t.documentNumber} | ${t.orderNo} | ${look} | ${String(t.uncertainFieldCount)} | ${t.purpose} (\`${stem}.json\`) |`;
  });
  const vendorRows = vendorTruths.map((t) => {
    const account = t.notOnRecord.length === 0 ? "On record" : "Another one";
    const stem = t.file.replace(/\.pdf$/, "");
    return `| \`${t.file}\` | ${KIND_NAMES[t.documentType]} ${t.documentNumber} | ${t.purchaseOrderNo} | ${t.vendorNo} | ${account} | ${t.purpose} (\`${stem}.json\`) |`;
  });
  return `# Demo documents

${DEMO_LABEL}. Fourteen PDFs of fictional companies, with USD prices and demo bank details that cannot be paid into. Nothing here is a real document, and none comes from a client.

Each file is tied to an order or a purchase order in the synthetic data (\`${DEMO_REFERENCE_DATE}\` is the reference date they are made on) and has a JSON file beside it with the ground truth: every field's value, its page and box (fractions of the page, from the top-left corner), and a confidence made up for the demo. A field is uncertain when its confidence is under the shared threshold of ${String(truths[0]?.confidenceThreshold ?? 0)}. When the app reads an uploaded copy, its Mock AI works out confidences of its own.

| File | Document | Order | Layout | Uncertain fields | What it is for |
| --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

Two more are what a vendor sends to Spectra: one proforma invoice for one purchase order, printed twice. Only the account differs, because that is how a changed account arrives. In their JSON files, \`notOnRecord\` names the bank details that are not the ones on the vendor's record.

| File | Document | Purchase order | Vendor | Account | What it is for |
| --- | --- | --- | --- | --- | --- |
${vendorRows.join("\n")}

## Making them again

These files are generated. Do not edit them by hand.

\`\`\`
pnpm docs:generate
\`\`\`

The dates on the files, and the number of a proforma invoice (which carries its date), are those of \`${DEMO_REFERENCE_DATE}\`. The dates in the app move with today, so after that day the three PIs of customer orders show another number in the app than the file prints. Every other number agrees on any day.

A test regenerates them all and compares them with these byte for byte, so the script and the files cannot drift apart. If a change to the synthetic data or to a layout changes a file, that test fails until the files are regenerated and committed.
`;
}

/** Every file of the demo folder: the PDFs, their ground truth, and the README. */
export async function generateDemoFiles(): Promise<GeneratedFile[]> {
  const dataset = createSyntheticDataset({
    referenceDate: DEMO_REFERENCE_DATE,
  });
  const files: GeneratedFile[] = [];
  const add = (stem: string, pdf: Uint8Array, truth: object): void => {
    files.push(
      { name: `${stem}.pdf`, bytes: pdf },
      {
        name: `${stem}.json`,
        bytes: text(`${JSON.stringify(truth, null, 2)}\n`),
      },
    );
  };
  const truths: GroundTruth[] = [];
  for (const demo of DEMO_FILES) {
    const { pdf, truth } = await renderDemoFile(demo, dataset);
    truths.push(truth);
    add(demo.stem, pdf, truth);
  }
  const vendorTruths: VendorPaperTruth[] = [];
  for (const paper of VENDOR_PAPERS) {
    const { pdf, truth } = await renderVendorPaper(paper, dataset);
    vendorTruths.push(truth);
    add(paper.stem, pdf, truth);
  }
  files.push({ name: "README.md", bytes: text(readme(truths, vendorTruths)) });
  return files;
}
