import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { AppConfig } from "../../config/app-config.js";
import { AiStatusService } from "../ai/ai-status.service.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import { DraftAiService } from "./draft-ai.service.js";

// A draft is text that a person reads and decides about. Nothing that talks to
// a model may hold the means to send it, and nothing under the AI or Spark
// modules may reach the drafts (ADR 0104). The check is made twice: on the
// imports, and on what Nest gives DraftAiService's constructor.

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

  it("is imported by nothing under the AI module or the Spark module", () => {
    expect(importersOf(resolve(SRC, "modules/ai"), "modules/drafts")).toEqual(
      [],
    );
    expect(
      importersOf(resolve(SRC, "modules/spark"), "modules/drafts"),
    ).toEqual([]);
  });

  it("reaches no mail module from the AI draft service, now or when one exists", () => {
    const file = join(DRAFTS, "draft-ai.service.ts");
    const reaches = importsOf(readFileSync(file, "utf8"))
      .filter((specifier) => specifier.startsWith("."))
      .map((specifier) => underSrc(resolve(dirname(file), specifier)));
    expect(reaches.filter((reach) => reach.includes("mail"))).toEqual([]);
    expect(importsOf(readFileSync(file, "utf8"))).not.toContain("nodemailer");
  });

  it("imports no mail library and no mail module anywhere in the drafts module, except the address parser", () => {
    const hits = sourceFiles(DRAFTS).flatMap((file) =>
      importsOf(readFileSync(file, "utf8"))
        .filter(
          (specifier) =>
            specifier === "nodemailer" ||
            // The reserved-address rule moved to the mail module in P-87
            // step 2: it is the one thing the drafts module takes from it.
            (specifier.includes("/mail/") &&
              !specifier.endsWith("/mail/domain/reserved-address.js")) ||
            specifier.includes("/mail.") ||
            specifier === "node:net" ||
            specifier === "node:tls" ||
            specifier === "node:http" ||
            specifier === "node:https",
        )
        .map((specifier) => `${underSrc(file)} imports ${specifier}`),
    );
    expect(hits).toEqual([]);
  });

  it("holds Prisma in the repository and nowhere else of the module", () => {
    const users = importersOf(DRAFTS, "generated/prisma");
    expect(users).toEqual(["modules/drafts/draft.repository.ts"]);
  });

  it("gives DraftAiService's constructor the gateway, the settings and a status reader, and nothing that sends", () => {
    const injected = (
      Reflect.getMetadata("self:paramtypes", DraftAiService) as {
        index: number;
        param: unknown;
      }[]
    )
      .sort((a, b) => a.index - b.index)
      .map((entry) => entry.param);
    expect(injected).toEqual([LlmGateway, AppConfig, AiStatusService]);
  });
});
