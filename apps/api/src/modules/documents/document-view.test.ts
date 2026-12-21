import { describe, expect, it } from "vitest";
import { toListRow } from "./document-view.js";
import type { DocumentListRecord } from "./document-types.js";

const record = (
  overrides: Partial<DocumentListRecord>,
): DocumentListRecord => ({
  id: "0198f2c8-0000-7000-8000-000000000001",
  fileName: "po.pdf",
  byteSize: 1234,
  objectKey: "documents/2026/12/a.pdf",
  status: "NEEDS_REVIEW",
  createdAt: new Date("2026-12-17T04:00:00.000Z"),
  ...overrides,
});

describe("toListRow", () => {
  it("maps the six fields of a row", () => {
    expect(toListRow(record({}))).toEqual({
      id: "0198f2c8-0000-7000-8000-000000000001",
      name: "po.pdf",
      kind: "pdf",
      byteSize: 1234,
      state: "needs_review",
      createdAt: "2026-12-17T04:00:00.000Z",
    });
  });

  it("reads jpeg from a .jpg key and null from an unknown extension", () => {
    expect(
      toListRow(record({ objectKey: "documents/2026/12/a.jpg" })).kind,
    ).toBe("jpeg");
    expect(
      toListRow(record({ objectKey: "documents/2026/12/a.exe" })).kind,
    ).toBeNull();
  });

  it("takes the kind from the key, never from the person's file name", () => {
    expect(toListRow(record({ fileName: "x.csv" })).kind).toBe("pdf");
  });

  it("throws for a deleted upload, so a broken query fails loudly", () => {
    expect(() => toListRow(record({ status: "DELETED" }))).toThrow(
      "A deleted upload reached the list",
    );
  });
});
