import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { AppConfig } from "../../config/app-config.js";
import { AiStatusService } from "../ai/ai-status.service.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import { Mailer } from "../mail/mailer.js";
import { DraftAiService } from "./draft-ai.service.js";
import { DraftSendService } from "./draft-send.service.js";
import { DraftsService } from "./drafts.service.js";

// A draft is text that a person reads and decides about. Nothing that talks to
// a model may hold the means to send it, and nothing under the AI or Spark
// modules may reach the drafts or the mail (ADR 0104). The check is made
// twice: on the imports, and on what Nest gives each constructor. Only
// DraftSendService holds the Mailer.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DRAFTS = resolve(SRC, "modules/drafts");

/** Every module specifier a source file imports, statically or with import(). */
function importsOf(source: string): string[] {
  const pattern =
    /(?:^|\s)(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|(?:^|\s)import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;
  return [...source.matchAll(pattern)].flatMap((match) => {
    const specifier = match[1] ?? match[2] ?? match[3];
    return specifier === undefined ? [] : [specifier];
  });
}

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

/** What a file of the drafts module imports from under src/, as paths without an extension. */
function reachesOf(file: string): string[] {
  return importsOf(readFileSync(file, "utf8"))
    .filter((specifier) => specifier.startsWith("."))
    .map((specifier) =>
      underSrc(resolve(dirname(file), specifier)).replace(/\.js$/, ""),
    );
}

const injectedOf = (target: object): unknown[] =>
  (
    (Reflect.getMetadata("self:paramtypes", target) ?? []) as {
      index: number;
      param: unknown;
    }[]
  )
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.param);

/** The files of `directory` that import something under `modulePath` (under src/, no extension). */
function importersOf(directory: string, modulePath: string): string[] {
  return sourceFiles(directory).flatMap((file) =>
    importsOf(readFileSync(file, "utf8"))
      .filter((specifier) => specifier.startsWith("."))
      .map((specifier) => underSrc(resolve(dirname(file), specifier)))
      .some(
        (reach) => reach === modulePath || reach.startsWith(`${modulePath}/`),
      )
      ? [underSrc(file)]
      : [],
  );
}

describe("what may reach the drafts", () => {
  it("reads the files, so the checks below are not empty", () => {
    expect(sourceFiles(DRAFTS).length).toBeGreaterThan(10);
    expect(sourceFiles(resolve(SRC, "modules/ai")).length).toBeGreaterThan(10);
    expect(sourceFiles(resolve(SRC, "modules/spark")).length).toBeGreaterThan(
      8,
    );
  });

  it("is imported by nothing under the AI module or the Spark module, and neither reaches the mail", () => {
    for (const module of ["modules/ai", "modules/spark"]) {
      expect(
        importersOf(resolve(SRC, module), "modules/drafts"),
        module,
      ).toEqual([]);
      expect(importersOf(resolve(SRC, module), "modules/mail"), module).toEqual(
        [],
      );
    }
  });

  it("is imported by nothing outside the drafts module and app.module.ts", () => {
    expect(
      importersOf(SRC, "modules/drafts").filter(
        (file) =>
          !file.startsWith("modules/drafts/") && file !== "app.module.ts",
      ),
    ).toEqual([]);
  });

  it("is reached by no queue, worker or event file, and no job or subscriber anywhere", () => {
    const files = sourceFiles(SRC).filter((file) => {
      const path = underSrc(file);
      return (
        path.startsWith("queue/") ||
        path.startsWith("worker/") ||
        path.includes("/events/") ||
        /\.(processor|worker|subscriber|listener|job|queue)\.ts$/.test(path)
      );
    });
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) {
      const reaches = reachesOf(file);
      expect(
        reaches.filter(
          (reach) =>
            reach.startsWith("modules/drafts") ||
            reach.startsWith("modules/mail"),
        ),
        underSrc(file),
      ).toEqual([]);
    }
    // The files that do reach them, for a reader to see: the two modules and
    // the app module, and the configuration, which reads only the pure rules.
    expect(
      importersOf(SRC, "modules/mail")
        .filter((file) => !file.startsWith("modules/mail/"))
        .sort(),
    ).toEqual([
      "config/env.schema.ts",
      "config/mail-settings.ts",
      "modules/drafts/domain/recipient-words.ts",
      "modules/drafts/draft-auditor.ts",
      "modules/drafts/draft-send.service.ts",
      "modules/drafts/drafts.module.ts",
      "modules/drafts/drafts.service.ts",
    ]);
  });

  it("reaches no mail module from the AI draft service, now or when one exists", () => {
    const file = join(DRAFTS, "draft-ai.service.ts");
    const reaches = importsOf(readFileSync(file, "utf8"))
      .filter((specifier) => specifier.startsWith("."))
      .map((specifier) => underSrc(resolve(dirname(file), specifier)));
    expect(reaches.filter((reach) => reach.includes("mail"))).toEqual([]);
    expect(importsOf(readFileSync(file, "utf8"))).not.toContain("nodemailer");
  });

  it("imports the mail library nowhere in src but modules/mail/mailpit-mailer.ts, and no network module in the drafts module", () => {
    const library = sourceFiles(SRC)
      .filter((file) =>
        importsOf(readFileSync(file, "utf8")).some(
          (specifier) =>
            specifier === "nodemailer" || specifier.startsWith("nodemailer/"),
        ),
      )
      .map(underSrc);
    expect(library).toEqual(["modules/mail/mailpit-mailer.ts"]);
    const network = sourceFiles(DRAFTS).flatMap((file) =>
      importsOf(readFileSync(file, "utf8"))
        .filter((specifier) =>
          ["node:net", "node:tls", "node:http", "node:https"].includes(
            specifier,
          ),
        )
        .map((specifier) => `${underSrc(file)} imports ${specifier}`),
    );
    expect(network).toEqual([]);
  });

  it("lets only the send service and the module reach the mail port and module, and the others only the address rule", () => {
    const allowed: Record<string, string[]> = {
      "modules/drafts/draft-send.service.ts": [
        "modules/mail/domain/outbound-mail",
        "modules/mail/domain/reserved-address",
        "modules/mail/mail-failure",
        "modules/mail/mailer",
      ],
      "modules/drafts/drafts.module.ts": ["modules/mail/mail.module"],
    };
    for (const file of sourceFiles(DRAFTS)) {
      const mail = reachesOf(file).filter((reach) =>
        reach.startsWith("modules/mail"),
      );
      const may = allowed[underSrc(file)] ?? [
        "modules/mail/domain/reserved-address",
      ];
      for (const reach of mail) {
        expect(may, `${underSrc(file)} imports ${reach}`).toContain(reach);
      }
    }
    const holders = sourceFiles(DRAFTS)
      .filter((file) => reachesOf(file).includes("modules/mail/mailer"))
      .map(underSrc);
    expect(holders).toEqual(["modules/drafts/draft-send.service.ts"]);
  });

  it("holds Prisma in the repository and nowhere else of the module", () => {
    const users = importersOf(DRAFTS, "generated/prisma");
    expect(users).toEqual(["modules/drafts/draft.repository.ts"]);
  });

  it("gives DraftAiService's constructor the gateway, the settings and a status reader, and nothing that sends", () => {
    expect(injectedOf(DraftAiService)).toEqual([
      LlmGateway,
      AppConfig,
      AiStatusService,
    ]);
  });

  it("gives the Mailer to DraftSendService and to no other class of the module", () => {
    expect(injectedOf(DraftSendService)).toContain(Mailer);
    expect(injectedOf(DraftsService)).not.toContain(Mailer);
    expect(injectedOf(DraftAiService)).not.toContain(Mailer);
  });
});
