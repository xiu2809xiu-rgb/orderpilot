import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { helpTopic } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { envSchema } from "./env.schema.js";

// The help guide says a few numbers that are settings of this API (ADR 0127).
// It names the defaults, which no server of ours changes, and the guide's
// package cannot read them: this test holds the two together.

const defaultOf = (name: keyof typeof envSchema.shape): string =>
  String(envSchema.shape[name].parse(undefined));

/** Everything a page of the guide says. */
function wordsOf(id: string): string {
  const topic = helpTopic(id);
  if (topic === undefined) throw new Error(`the guide has no ${id}`);
  return [topic.intro, ...topic.steps, topic.note].join(" ");
}

describe("the numbers in the help guide", () => {
  it("are the largest file of each kind that the API takes", () => {
    expect(wordsOf("file-types")).toContain(
      `A PDF of up to ${defaultOf("DOCUMENT_MAX_PDF_MB")} MB, a PNG or JPEG of up to ${defaultOf("DOCUMENT_MAX_IMAGE_MB")} MB, an XLSX of up to ${defaultOf("DOCUMENT_MAX_XLSX_MB")} MB, or a CSV of up to ${defaultOf("DOCUMENT_MAX_CSV_MB")} MB.`,
    );
  });

  it("are the uploads that one person may make in an hour and in a day", () => {
    expect(wordsOf("upload-limit")).toContain(
      `Up to ${defaultOf("DOCUMENT_UPLOADS_PER_HOUR")} files an hour, and up to ${defaultOf("DOCUMENT_UPLOADS_PER_DAY")} a day.`,
    );
  });

  it("are the time at which the demo goes back to its sample data", () => {
    const timer = readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../infra/deploy/orderpilot-backup.timer",
      ),
      "utf8",
    );
    const at = /^OnCalendar=\S+ (\d\d:\d\d):00 Asia\/Singapore$/m.exec(timer);
    expect(wordsOf("demo-reset")).toContain(
      `Every night at about ${at?.[1] ?? "no time"}, Singapore time`,
    );
  });
});
