import { describe, expect, it } from "vitest";
import { cleanFileName, FALLBACK_FILE_NAME } from "./file-name.js";

const enc = encodeURIComponent;

describe("cleanFileName", () => {
  it("keeps an ordinary name", () => {
    expect(cleanFileName(enc("PO 4501 - Acme.pdf"))).toBe("PO 4501 - Acme.pdf");
  });

  it("decodes an en dash, an accent and a Chinese name the browser percent-encoded", () => {
    expect(cleanFileName(enc("PO 4501 \u2013 Acme.pdf"))).toBe(
      "PO 4501 \u2013 Acme.pdf",
    );
    expect(cleanFileName(enc("Bon de commande \u00e9t\u00e9.pdf"))).toBe(
      "Bon de commande \u00e9t\u00e9.pdf",
    );
    expect(cleanFileName(enc("\u91c7\u8d2d\u8ba2\u5355 001.pdf"))).toBe(
      "\u91c7\u8d2d\u8ba2\u5355 001.pdf",
    );
  });

  it("drops any folder, whatever the separator or how it was encoded", () => {
    expect(cleanFileName(enc("C:\\Users\\me\\po.pdf"))).toBe("po.pdf");
    expect(cleanFileName(enc("/etc/passwd/po.pdf"))).toBe("po.pdf");
    expect(cleanFileName("..%2F..%2Fpo.pdf")).toBe("po.pdf");
    expect(cleanFileName("..%5C..%5Cpo.pdf")).toBe("po.pdf");
  });

  it("removes control characters, also ones that were percent-encoded", () => {
    expect(cleanFileName("po%00%0A%0D%1B.pdf")).toBe("po.pdf");
    expect(cleanFileName(enc("a\u0007b\u007fc.pdf"))).toBe("abc.pdf");
  });

  it("removes invisible characters: zero-width, soft hyphen, bidirectional marks, the BOM", () => {
    const sneaky = "p\u200bo\u00ad\u202egnp.pdf\u202c\u2066\ufeff";
    expect(cleanFileName(enc(sneaky))).toBe("pognp.pdf");
  });

  it("removes the invisible characters that are not in the format and separator categories", () => {
    // Hangul filler, Braille blank, combining grapheme joiner, a variation selector,
    // Khmer inherent vowel and a Mongolian free variation selector.
    expect(cleanFileName("po%E3%85%A4%E2%A0%80%CD%8F%EF%B8%8F.pdf")).toBe(
      "po.pdf",
    );
    expect(cleanFileName(enc("p឴o᠋x.pdf"))).toBe("pox.pdf");
    expect(cleanFileName(enc("ﾠpo.pdf"))).toBe("po.pdf");
  });

  it("falls back when the name is only invisible characters", () => {
    expect(cleanFileName("%E3%85%A4%E3%85%A4")).toBe(FALLBACK_FILE_NAME);
    expect(cleanFileName("%E2%A0%80")).toBe(FALLBACK_FILE_NAME);
    expect(cleanFileName(enc("️︎ㅤ"))).toBe(FALLBACK_FILE_NAME);
  });

  it("folds runs of white space into one space and trims", () => {
    expect(cleanFileName(enc("  PO \t\t 4501   .pdf  "))).toBe("PO 4501 .pdf");
  });

  it("keeps 120 characters and not 120 UTF-16 units: a cut never splits an emoji-sized character", () => {
    const long = `${"a".repeat(200)}.pdf`;
    expect(cleanFileName(enc(long))).toBe("a".repeat(120));
    const astral = "\u{20bb7}".repeat(150);
    const cut = cleanFileName(enc(astral));
    expect(Array.from(cut)).toHaveLength(120);
    expect(cut).toBe("\u{20bb7}".repeat(120));
  });

  it("falls back when nothing usable is left, or the header is absent", () => {
    expect(cleanFileName(undefined)).toBe(FALLBACK_FILE_NAME);
    expect(cleanFileName("")).toBe(FALLBACK_FILE_NAME);
    expect(cleanFileName("%00%0A")).toBe(FALLBACK_FILE_NAME);
    expect(cleanFileName(enc("folder/"))).toBe(FALLBACK_FILE_NAME);
  });

  it("keeps a header that is not valid percent-encoding as it was sent", () => {
    expect(cleanFileName("100%.pdf")).toBe("100%.pdf");
  });
});
