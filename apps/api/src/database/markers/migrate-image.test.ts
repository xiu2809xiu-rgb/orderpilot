import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const API_DIR = new URL("../../../", import.meta.url);

describe("the migrate image's command (#466)", () => {
  const dockerfile = readFileSync(new URL("Dockerfile", API_DIR), "utf8");
  // The last CMD of the file is the migrate target's: it is the last stage.
  const cmd = dockerfile
    .split("\n")
    .filter((l) => l.startsWith("CMD "))
    .at(-1);

  it("migrates, then records the markers, then seeds, in that order", () => {
    expect(cmd).toBeDefined();
    const steps = [
      "prisma migrate deploy",
      "node dist/database/markers/record-migration-markers.js",
      "node dist/database/seed/seed.js",
    ];
    const at = steps.map((step) => cmd?.indexOf(step) ?? -1);
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("names a file that exists once compiled", () => {
    // dist/ mirrors src/, so the source file is the one the path names.
    expect(
      existsSync(
        new URL("src/database/markers/record-migration-markers.ts", API_DIR),
      ),
    ).toBe(true);
    expect(existsSync(new URL("src/database/seed/seed.ts", API_DIR))).toBe(
      true,
    );
  });

  it("runs on the server as other steps, which exist once compiled too (#804)", () => {
    const compose = readFileSync(
      new URL("../../infra/deploy/docker-compose.prod.yml", API_DIR),
      "utf8",
    );
    const command = compose
      .split("\n")
      .filter((line) => line.includes("prisma migrate deploy &&"));
    expect(command).toHaveLength(1);
    const scripts = [
      ...(command[0] ?? "").matchAll(/node dist\/([\w/-]+)\.js/g),
    ].map((match) => match[1] ?? "");
    expect(scripts).toHaveLength(2);
    for (const script of scripts) {
      expect(existsSync(new URL(`src/${script}.ts`, API_DIR)), script).toBe(
        true,
      );
    }
  });
});
