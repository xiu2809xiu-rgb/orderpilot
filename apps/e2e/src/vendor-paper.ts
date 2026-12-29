import type { Browser } from "@playwright/test";

/** What a made-up vendor's proforma invoice says. The details must be obviously fake. */
export interface VendorPaper {
  readonly vendor: string;
  readonly number: string;
  readonly accountNo: string;
  readonly swiftCode: string;
  readonly iban: string;
}

const LINES = [
  ["SYN-SSD-960", "Synthetic solid state drive, 960 GB", 60, 74.5],
  ["SYN-MEM-32", "Synthetic memory module, 32 GB", 80, 61.25],
  ["SYN-CAB-2M", "Synthetic network cable, 2 m", 200, 2.1],
] as const;

const money = (amount: number): string =>
  amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const day = (daysFromNow: number): string =>
  new Date(Date.now() + daysFromNow * 86_400_000).toISOString().slice(0, 10);

function pageOf({
  vendor,
  number,
  accountNo,
  swiftCode,
  iban,
}: VendorPaper): string {
  const total = LINES.reduce(
    (sum, [, , count, price]) => sum + count * price,
    0,
  );
  const rows = LINES.map(
    ([part, description, count, price]) =>
      `<tr><td>${part}</td><td>${description}</td><td class="n">${String(count)}</td><td class="n">${money(price)}</td><td class="n">${money(count * price)}</td></tr>`,
  ).join("");
  const facts = [
    ["PI No", number],
    ["PI date", day(-2)],
    ["Valid until", day(28)],
    ["Currency", "USD"],
  ];
  const box = [
    ["Beneficiary", vendor],
    ["Bank", "Demo Bank (not a real bank)"],
    ["Account No", accountNo],
    ["SWIFT", swiftCode],
    ["IBAN", iban],
  ];
  const pairs = (list: string[][]) =>
    list
      .map(
        ([label, value]) =>
          `<tr><th>${label ?? ""}</th><td>${value ?? ""}</td></tr>`,
      )
      .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${number}</title><style>
    body { font: 11pt/1.5 Arial, sans-serif; color: #1a2433; margin: 0 }
    header { border-bottom: 2px solid #7a4a1d; padding-bottom: 10pt; margin-bottom: 16pt }
    h1 { font-size: 20pt; margin: 0; color: #7a4a1d }
    h2 { font-size: 15pt; margin: 0 0 8pt }
    h3 { font-size: 11pt; margin: 18pt 0 4pt }
    table { border-collapse: collapse }
    .pairs th { text-align: left; font-weight: 600; padding: 1pt 28pt 1pt 0 }
    .lines { width: 100%; margin-top: 16pt }
    .lines th, .lines td { border: 1px solid #b9c0ca; padding: 5pt 8pt; text-align: left }
    .lines .n { text-align: right }
    footer { margin-top: 26pt; color: #5a6675; font-size: 9pt }
  </style></head><body>
    <header><h1>${vendor}</h1><div>1 Demo Road, Demo City</div></header>
    <h2>PROFORMA INVOICE</h2>
    <table class="pairs">${pairs(facts)}</table>
    <h3>Bill to</h3>
    <div>Spectra Demo Pte Ltd</div><div>18 Demo Quay, #00-00, Singapore 000000</div>
    <table class="lines"><tr><th>Part Number</th><th>Description</th><th class="n">Quantity</th><th class="n">Unit Price</th><th class="n">Amount</th></tr>${rows}<tr><th colspan="4" class="n">Total</th><td class="n">${money(total)}</td></tr></table>
    <h3>Payment details</h3>
    <table class="pairs">${pairs(box)}</table>
    <footer>Synthetic demo data. Not a real company, and not a real account.</footer>
  </body></html>`;
}

/**
 * A vendor's proforma invoice to Spectra as a PDF, printed by the browser of the
 * run, so that a run can choose the vendor and the bank details on it.
 */
export async function vendorPaper(
  browser: Browser,
  paper: VendorPaper,
): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    await page.setContent(pageOf(paper));
    return await page.pdf({
      format: "A4",
      margin: { top: "18mm", bottom: "18mm", left: "18mm", right: "18mm" },
      printBackground: true,
    });
  } finally {
    await page.close();
  }
}
