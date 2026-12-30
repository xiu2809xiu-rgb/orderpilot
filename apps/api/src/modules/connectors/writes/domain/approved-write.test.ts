import { describe, expect, it } from "vitest";
import {
  ApprovedWrite,
  isIssued,
  issueApprovedWrite,
} from "./approved-write.js";
import { customer } from "./write-fixtures.js";
import { previewHashOf } from "./write-preview.js";

const parts = {
  approvalId: "a1",
  connectorId: "business-central",
  previewHash: previewHashOf("business-central", customer),
  command: customer,
};

describe("a grant to write", () => {
  it("is recognised when the gate issued it", () => {
    expect(isIssued(issueApprovedWrite(parts))).toBe(true);
  });

  it("is not recognised as a plain object, a constructed one or a copy of an issued one", () => {
    const real = issueApprovedWrite(parts);
    expect(isIssued({ ...parts })).toBe(false);
    expect(isIssued(Object.fromEntries(Object.entries(real)))).toBe(false);
    expect(isIssued(Object.create(real))).toBe(false);
    expect(
      isIssued(structuredClone(Object.fromEntries(Object.entries(real)))),
    ).toBe(false);
    expect(
      isIssued(
        new ApprovedWrite(
          "a1",
          "business-central",
          parts.previewHash,
          customer,
        ),
      ),
    ).toBe(false);
    expect(isIssued(null)).toBe(false);
  });

  it("keeps its own copy of the command, so changing the original later changes nothing", () => {
    const command = structuredClone(customer);
    const grant = issueApprovedWrite({ ...parts, command });
    command.displayName = "Changed after issue";
    expect(grant.command).toEqual(customer);
    expect(Object.isFrozen(grant)).toBe(true);
  });
});
