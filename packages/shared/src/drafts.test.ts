import { describe, expect, it } from "vitest";
import {
  DRAFT_BODY_MAX_LENGTH,
  DRAFT_SUBJECT_MAX_LENGTH,
  draftCreateSchema,
  draftDiscardSchema,
  draftListQuerySchema,
  draftUpdateSchema,
} from "./drafts.js";
import { ERROR_HTTP_STATUS } from "./errors.js";
import { DEFAULT_ROLE_PERMISSIONS } from "./permissions.js";

const create = {
  kind: "CUSTOMER_ORDER_UPDATE",
  subjectType: "ORDER",
  subjectNo: "SO-20261101-0001",
  mode: "ai",
};

describe("the draft create body", () => {
  it("takes a kind, a subject and a mode, and an optional recipient", () => {
    expect(draftCreateSchema.parse(create)).toEqual(create);
    expect(
      draftCreateSchema.parse({ ...create, mode: "blank", recipient: "a@b.c" })
        .recipient,
    ).toBe("a@b.c");
  });

  it("refuses a field the server decides, such as the origin or the status", () => {
    expect(
      draftCreateSchema.safeParse({ ...create, origin: "PERSON" }).success,
    ).toBe(false);
    expect(
      draftCreateSchema.safeParse({ ...create, status: "SENT" }).success,
    ).toBe(false);
  });

  it("refuses an unknown kind, a missing subject and an unknown mode", () => {
    for (const bad of [
      { ...create, kind: "SPR_NOTE" },
      { ...create, subjectNo: "" },
      { ...create, mode: "auto" },
    ]) {
      expect(draftCreateSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("the draft update body", () => {
  it("needs the version the person saw and at least one change", () => {
    expect(draftUpdateSchema.safeParse({ version: 1 }).success).toBe(false);
    expect(
      draftUpdateSchema.safeParse({ version: 1, subject: "Hello" }).success,
    ).toBe(true);
    expect(draftUpdateSchema.safeParse({ subject: "Hello" }).success).toBe(
      false,
    );
  });

  it("refuses a line break in the subject and a NUL in the text", () => {
    for (const subject of ["a\r\nBcc: x@y.z", "a\nb", "a\rb", "a\0b"]) {
      expect(draftUpdateSchema.safeParse({ version: 1, subject }).success).toBe(
        false,
      );
    }
    expect(
      draftUpdateSchema.safeParse({ version: 1, body: "a\0b" }).success,
    ).toBe(false);
    expect(
      draftUpdateSchema.safeParse({ version: 1, body: "a\r\nb\n\nc" }).success,
    ).toBe(true);
  });

  it("holds the limits the web form uses too", () => {
    const over = (n: number): string => "x".repeat(n);
    expect(
      draftUpdateSchema.safeParse({
        version: 1,
        subject: over(DRAFT_SUBJECT_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      draftUpdateSchema.safeParse({
        version: 1,
        subject: over(DRAFT_SUBJECT_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      draftUpdateSchema.safeParse({
        version: 1,
        body: over(DRAFT_BODY_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(draftUpdateSchema.safeParse({ version: 1, body: "" }).success).toBe(
      false,
    );
  });
});

describe("the other draft shapes", () => {
  it("discards at a version, with an optional short reason", () => {
    expect(draftDiscardSchema.safeParse({ version: 2 }).success).toBe(true);
    expect(draftDiscardSchema.safeParse({ reason: "x" }).success).toBe(false);
  });

  it("lists with the page query and three filters", () => {
    expect(
      draftListQuerySchema.parse({ subjectType: "ORDER", status: "DRAFT" }),
    ).toMatchObject({ page: 1, pageSize: 25, status: "DRAFT" });
    expect(draftListQuerySchema.safeParse({ status: "SENDING" }).success).toBe(
      false,
    );
  });
});

describe("the draft rules in the shared tables", () => {
  it("answers a refused draft with 422", () => {
    expect(ERROR_HTTP_STATUS.DRAFT_CONTENT_REFUSED).toBe(422);
    expect(ERROR_HTTP_STATUS.DRAFT_NOT_AVAILABLE).toBe(422);
  });

  it("gives the two draft permissions to Support and to nobody else by default", () => {
    const holders = (permission: "drafts.read" | "drafts.edit"): string[] =>
      Object.entries(DEFAULT_ROLE_PERMISSIONS)
        .filter(([, held]) => held.includes(permission))
        .map(([role]) => role);
    expect(holders("drafts.read")).toEqual(["SUPPORT"]);
    expect(holders("drafts.edit")).toEqual(["SUPPORT"]);
  });
});
