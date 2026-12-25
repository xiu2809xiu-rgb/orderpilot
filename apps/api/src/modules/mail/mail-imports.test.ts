import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importsOf } from "../../../test/support/imports-of.js";

// The mail library is imported in one file, so its pooled, sendmail, SES,
// file and URL features stay out of reach (ADR 0104). The lint rule says so
// too; this test says so in a way that does not depend on the lint config.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MAIL = resolve(SRC, "modules/mail");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
      ? [path]
      : [];
  });
}

const underSrc = (path: string): string =>
  relative(SRC, path).split(sep).join("/");

describe("what imports the mail library", () => {
  it("reads the files, so the checks below are not empty", () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(300);
    expect(sourceFiles(MAIL).length).toBeGreaterThanOrEqual(8);
  });

  it("is imported by modules/mail/mailpit-mailer.ts and by nothing else in src", () => {
    const importers = sourceFiles(SRC)
      .filter((file) =>
        importsOf(readFileSync(file, "utf8")).some(
          (specifier) =>
            specifier === "nodemailer" || specifier.startsWith("nodemailer/"),
        ),
      )
      .map(underSrc);
    expect(importers).toEqual(["modules/mail/mailpit-mailer.ts"]);
  });

  it("keeps the domain files of the mail module free of Nest, HTTP, Prisma and the library", () => {
    const domain = sourceFiles(resolve(MAIL, "domain"));
    expect(domain.length).toBeGreaterThanOrEqual(3);
    for (const file of domain) {
      for (const specifier of importsOf(readFileSync(file, "utf8"))) {
        expect(specifier, underSrc(file)).not.toMatch(
          /^(@nestjs\/|nodemailer|@prisma\/|express|node:(net|tls|http|https))/,
        );
        expect(specifier, underSrc(file)).not.toContain("generated/prisma");
      }
    }
  });
});
