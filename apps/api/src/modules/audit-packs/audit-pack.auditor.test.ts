import { describe, expect, it, vi } from "vitest";
import type { AuditInput, AuditService } from "../../audit/audit.service.js";
import { AuditPackAuditor } from "./audit-pack.auditor.js";
import { actor } from "./testing/pack-kit.contract.js";

const REQUEST = { ip: "203.0.113.7", traceId: "pack-trace" };
const FIGURES = { orders: 2, files: 7, bytes: 81_234, buildMs: 412 };

function trail() {
  const rows: AuditInput[] = [];
  const service: Pick<AuditService, "record"> = {
    record: vi.fn((row: AuditInput) => {
      rows.push(row);
      return Promise.resolve({} as never);
    }),
  };
  return { rows, auditor: new AuditPackAuditor(service as AuditService) };
}

describe("the audit row of a pack", () => {
  it("says who took out which papers, how many, how fast it was made, and the hash of the file", async () => {
    const { rows, auditor } = trail();
    const who = actor("FINANCE");
    await auditor.built(
      who,
      { kind: "month", value: "2026-12" },
      { ...FIGURES, leftOut: 3, sha256: "ab12" },
      REQUEST,
    );
    expect(rows).toEqual([
      {
        actor: { kind: "user", userId: who.userId, role: "FINANCE" },
        action: "audit-pack.built",
        entityType: "AuditPack",
        entityId: "month:2026-12",
        summary: "Mei Tan took out an audit pack of December 2026",
        changes: {
          scope: "month",
          value: "2026-12",
          orders: 2,
          files: 7,
          leftOut: 3,
          bytes: 81_234,
          buildMs: 412,
          sha256: "ab12",
          demoSession: false,
        },
        ip: "203.0.113.7",
        traceId: "pack-trace",
      },
    ]);
  });

  it("names a customer by the number, which never changes", async () => {
    const { rows, auditor } = trail();
    await auditor.brokenOff(
      { ...actor(), demo: true },
      { kind: "customer", value: "C-0001" },
      FIGURES,
      REQUEST,
    );
    expect(rows[0]).toMatchObject({
      action: "audit-pack.broken-off",
      entityId: "customer:C-0001",
      summary: "An audit pack of customer C-0001 for Mei Tan was broken off",
      changes: { ...FIGURES, demoSession: true },
    });
    // It never became a file, so it has no hash.
    expect(rows[0]?.changes).not.toHaveProperty("sha256");
  });
});
