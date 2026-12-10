import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_LIMITS } from "@orderpilot/shared";
import { PdfSniffer } from "./pdf-sniffer.js";

const sniffer = new PdfSniffer();

/** A small PDF-shaped body: the header, a page tree, then `extra` objects, then the trailer. */
function pdf(extra = ""): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n${extra}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    "latin1",
  );
}

/** Bytes that look like compressed data and are the same on every run. */
function noise(length: number): Buffer {
  const out = Buffer.alloc(length);
  let block = createHash("sha256").update("noise").digest();
  for (let at = 0; at < length; at += block.length) {
    block.copy(out, at, 0, Math.min(block.length, length - at));
    block = createHash("sha256").update(block).digest();
  }
  return out;
}

const ACTIVE = [
  "/JavaScript",
  "/Launch",
  "/OpenAction",
  "/EmbeddedFile",
  "/RichMedia",
  "/SubmitForm",
  "/XFA",
];

describe("PdfSniffer", () => {
  it("accepts a plain PDF", () => {
    expect(sniffer.sniff(pdf())).toEqual({ ok: true });
  });

  it("refuses an empty body and one under the smallest size as empty", () => {
    expect(sniffer.sniff(Buffer.alloc(0))).toEqual({
      ok: false,
      code: "empty",
    });
    const tiny = Buffer.from("%PDF-1.4\n%%EOF");
    expect(tiny.length).toBeLessThan(DOCUMENT_LIMITS.minBytes);
    expect(sniffer.sniff(tiny)).toEqual({ ok: false, code: "empty" });
  });

  it("refuses a file that does not start with %PDF- at offset 0, even with junk before a real header", () => {
    const zip = Buffer.concat([Buffer.from("PK\u0003\u0004"), noise(400)]);
    expect(sniffer.sniff(zip)).toEqual({ ok: false, code: "not_pdf" });
    const junkFirst = Buffer.concat([Buffer.from("\n"), pdf()]);
    expect(sniffer.sniff(junkFirst)).toEqual({ ok: false, code: "not_pdf" });
  });

  it("refuses a PDF with no %%EOF as cut off, and one whose %%EOF is more than 1,024 bytes from the end", () => {
    const whole = pdf();
    const cut = whole.subarray(0, whole.length - 20);
    expect(sniffer.sniff(cut)).toEqual({ ok: false, code: "cut_off" });
    const padded = Buffer.concat([whole, Buffer.alloc(1100, 0x20)]);
    expect(sniffer.sniff(padded)).toEqual({ ok: false, code: "cut_off" });
    const nearEnd = Buffer.concat([whole, Buffer.alloc(900, 0x20)]);
    expect(sniffer.sniff(nearEnd)).toEqual({ ok: true });
  });

  it.each(ACTIVE)("refuses %s as active content and names it", (name) => {
    expect(sniffer.sniff(pdf(`3 0 obj\n<< ${name} 4 0 R >>\nendobj`))).toEqual({
      ok: false,
      code: "active_content",
      matched: name,
    });
  });

  it("refuses /Encrypt as encrypted", () => {
    expect(
      sniffer.sniff(pdf("trailer\n<< /Encrypt 9 0 R /ID [<aa><bb>] >>")),
    ).toEqual({ ok: false, code: "encrypted", matched: "/Encrypt" });
  });

  it("matches a name only as a whole name: /JSON, /JSX, /AAA and /OpenActions are not active content", () => {
    for (const word of ["/JSON", "/JSX", "/AAA", "/OpenActions", "/Launcher"]) {
      expect(sniffer.sniff(pdf(`<< ${word} true >>`)), word).toEqual({
        ok: true,
      });
    }
  });

  it.each([
    ["(", "/Launch(x)"],
    [")", "/Launch)"],
    ["<", "/Launch<41>"],
    [">", "/Launch>>"],
    ["[", "/Launch[ 1 ]"],
    ["]", "/Launch]"],
    ["{", "/Launch{"],
    ["}", "/Launch}"],
    ["/", "/Launch/Next"],
    ["%", "/Launch%comment"],
    ["space", "/Launch 7 0 R"],
    ["tab", "/Launch\t7 0 R"],
    ["CR", "/Launch\r7 0 R"],
    ["LF", "/Launch\n7 0 R"],
    ["FF", "/Launch\f7 0 R"],
    ["NUL", "/Launch\u00007 0 R"],
  ])("refuses a name followed by %s", (_label, text) => {
    expect(sniffer.sniff(pdf(text))).toMatchObject({
      ok: false,
      code: "active_content",
    });
  });

  it("leaves the three-letter names /JS and /AA to the reader, so chance bytes cannot refuse a file", () => {
    expect(sniffer.sniff(pdf("/AA 7 0 R /JS (x)"))).toEqual({ ok: true });
  });

  it("does not take one fixed run of noise for a name, though the letters are inside it (this shows the whole-name rule, not the chance rate)", () => {
    const body = noise(2_000_000);
    for (let at = 1000; at < 1_900_000; at += 100_000) {
      // Each token followed by a letter, as binary data would have it.
      body.write("/AAx/JSx/Launchx/Encryptx", at, "latin1");
    }
    const file = Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      body,
      Buffer.from("\n%%EOF\n"),
    ]);
    expect(sniffer.sniff(file)).toEqual({ ok: true });
  });

  it("lets a hex-escaped name through: the scan is a first filter, and the reader of the next step is the real check", () => {
    expect(sniffer.sniff(pdf("<< /J#61vaScript 4 0 R >>"))).toEqual({
      ok: true,
    });
  });

  it("accepts every demo PDF the repository ships, so the end-to-end upload of one is not refused", () => {
    const dir = resolve(
      import.meta.dirname,
      "../../../../../web/public/demo-documents",
    );
    const names = readdirSync(dir).filter((name) => name.endsWith(".pdf"));
    expect(names.length).toBeGreaterThanOrEqual(12);
    for (const name of names) {
      expect(sniffer.sniff(readFileSync(resolve(dir, name))), name).toEqual({
        ok: true,
      });
    }
  });
});
