import { BLACK, Canvas, type Color } from "./canvas.js";
import { DEMO_LABEL } from "./model.js";
import { writeTextPdf, type PdfMeta } from "./pdf.js";

/**
 * Three documents that are not one of the four the demo makes: an air waybill,
 * a bill of lading and a quotation. They exist so the document-type figure has
 * a case for every type the classifier can name (ADR 0097), and they are
 * committed beside the Chromium-printed PO in apps/api/test/fixtures/documents.
 *
 * Each is one page of text with a title line, the line "Synthetic demo data", a
 * reference and a few rows. Nothing on it says another type: the rows avoid the
 * names of the types, so the title is the only evidence, as on a real paper.
 */
export interface TypeFixture {
  /** The file name without its extension. */
  readonly stem: string;
  readonly documentType: "AWB" | "BILL_OF_LADING" | "OTHER";
  readonly title: string;
  readonly reference: string;
  readonly rows: readonly (readonly [string, string])[];
}

export const TYPE_FIXTURES: readonly TypeFixture[] = [
  {
    stem: "type-awb",
    documentType: "AWB",
    title: "AIR WAYBILL",
    reference: "Reference 176-00000001",
    rows: [
      ["Shipper", "Demo Exports Pte Ltd, Singapore"],
      ["Consignee", "Demo Imports Ltd, Colombo"],
      ["Flight", "DEMO 101, 04 Nov 2026"],
      ["Pieces", "12"],
      ["Gross weight", "84.0 kg"],
    ],
  },
  {
    stem: "type-bill-of-lading",
    documentType: "BILL_OF_LADING",
    title: "BILL OF LADING",
    reference: "Reference DEMOBL000001",
    rows: [
      ["Shipper", "Demo Exports Pte Ltd, Singapore"],
      ["Consignee", "Demo Imports Ltd, Chittagong"],
      ["Vessel", "MV DEMO STAR, voyage 026E"],
      ["Port of loading", "Singapore"],
      ["Packages", "6 cartons"],
    ],
  },
  {
    stem: "type-other",
    documentType: "OTHER",
    title: "QUOTATION",
    reference: "Reference QT-DEMO-0001",
    rows: [
      ["Prepared for", "Demo Imports Ltd, Dubai"],
      ["Valid until", "30 Nov 2026"],
      ["Item", "DEMO-KB-0001, 50 pieces"],
      ["Unit price", "USD 12.50"],
      ["Terms", "30 days"],
    ],
  },
];

const MUTED: Color = [0.35, 0.35, 0.38];
const LEFT = 58;

/** The drawing of one fixture: a title line, the demo label, a reference and rows. */
export function drawTypeFixture(fixture: TypeFixture): Canvas {
  const canvas = new Canvas();
  canvas.text(fixture.title, LEFT, 90, {
    font: "sansBold",
    size: 20,
    color: BLACK,
  });
  canvas.text(DEMO_LABEL, LEFT, 112, { font: "sans", size: 10, color: MUTED });
  canvas.text(fixture.reference, LEFT, 150, { font: "sans", size: 11 });
  fixture.rows.forEach(([label, value], i) => {
    const y = 200 + i * 24;
    canvas.text(label, LEFT, y, { font: "sans", size: 10, color: MUTED });
    canvas.text(value, LEFT + 130, y, { font: "sans", size: 11 });
  });
  return canvas;
}

/** The PDF of one fixture. Its metadata is fixed by `newPdf`, so the bytes are the same on any day. */
export async function renderTypeFixture(
  fixture: TypeFixture,
): Promise<Uint8Array> {
  const meta: PdfMeta = {
    title: `${fixture.title} ${fixture.reference}`,
    subject: `${DEMO_LABEL}. A document for the document-type figure.`,
    keywords: [DEMO_LABEL],
  };
  return writeTextPdf(drawTypeFixture(fixture).pages, meta);
}

/** Each fixture's PDF, and the truth file beside it: the type and nothing else a reader could use. */
export async function generateTypeFixtureFiles(): Promise<
  { name: string; bytes: Uint8Array }[]
> {
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const fixture of TYPE_FIXTURES) {
    files.push(
      { name: `${fixture.stem}.pdf`, bytes: await renderTypeFixture(fixture) },
      {
        name: `${fixture.stem}.truth.json`,
        bytes: new TextEncoder().encode(
          `${JSON.stringify(
            {
              label: DEMO_LABEL,
              file: `${fixture.stem}.pdf`,
              documentType: fixture.documentType,
            },
            null,
            2,
          )}\n`,
        ),
      },
    );
  }
  return files;
}
