import type { ConnectorSummary } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AuditService } from "../../../audit/audit.service.js";
import type { AuthUser } from "../../../auth/auth-context.js";
import { NotFoundError } from "../../../common/domain-error.js";
import type { Database } from "../../../database/database.js";
import { MetricsService } from "../../../telemetry/metrics.service.js";
import type { ConnectorProbe } from "../connector-probe.js";
import type { ConnectorHealth } from "../domain/system-connector.js";
import { FakeClock } from "../testing/fake-runtime.contract.js";
import { summaryOf } from "./connector-catalogue.js";
import type {
  CheckToStore,
  ConnectorRecord,
  ConnectorStatusRepository,
} from "./connector-status.repository.js";
import {
  CHECK_COULD_NOT_RUN,
  ConnectorStatusService,
} from "./connector-status.service.js";

const user: AuthUser = {
  id: "0195a1c0-0000-7000-8000-000000000001",
  email: "admin@example.test",
  displayName: "Admin",
  role: "SYSTEM_ADMIN",
};
const info = { ip: "127.0.0.1", traceId: "trace-1" };

class MemoryRows {
  row: ConnectorRecord | null = null;
  upserts = 0;

  findByKey(): Promise<ConnectorRecord | null> {
    return Promise.resolve(this.row);
  }

  upsertCheck(key: string, check: CheckToStore): Promise<ConnectorRecord> {
    this.upserts += 1;
    this.row = {
      id: "row-1",
      key,
      displayName: check.displayName,
      source: check.source,
      mock: check.mock,
      lastStatus: check.status,
      lastDetail: check.detail,
      lastCheckedAt: check.checkedAt,
      lastAnsweredAt: check.answeredAt ?? this.row?.lastAnsweredAt ?? null,
    };
    return Promise.resolve(this.row);
  }
}

function rig(
  health: () => Promise<ConnectorHealth> = () =>
    Promise.resolve({
      status: "up",
      checkedAt: "2026-12-01T10:00:00.000Z",
      detail: "Business Central answered",
    }),
  id = "business-central",
) {
  const rows = new MemoryRows();
  const clock = new FakeClock();
  const metrics = new MetricsService();
  const events: { action: string; entityId: string; changes: unknown }[] = [];
  let probes = 0;
  const probe: ConnectorProbe = {
    id,
    label: "Business Central",
    mock: true,
    stockBasis: "all-open-lines",
    writable: false,
    supports: () => true,
    health: () => {
      probes += 1;
      return health();
    },
  };
  const audit = {
    record: (event: { action: string; entityId: string; changes: unknown }) => {
      events.push(event);
      return Promise.resolve({});
    },
  } as unknown as AuditService;
  const database = {
    transaction: <T>(work: () => Promise<T>) => work(),
  } as unknown as Database;
  const service = new ConnectorStatusService(
    probe,
    rows as unknown as ConnectorStatusRepository,
    database,
    audit,
    metrics,
    clock,
  );
  return { service, rows, clock, metrics, events, probes: () => probes };
}

describe("ConnectorStatusService", () => {
  it("lists the connector with the times of its row", async () => {
    const { service, clock } = rig();
    const [first] = await service.list();
    expect(first).toMatchObject({
      key: "business-central",
      source: "business-central",
      mock: true,
      status: "up",
      detail: "Business Central answered",
      checkedAt: clock.now().toISOString(),
      answeredAt: clock.now().toISOString(),
    });
    expect(first?.kinds.find((k) => k.kind === "customers")?.owner).toBe(
      "connector",
    );
    expect(first?.kinds.find((k) => k.kind === "sprs")?.owner).toBe(
      "synthetic",
    );
  });

  it("refreshes a check older than thirty seconds and leaves a newer one alone", async () => {
    const { service, clock, probes } = rig();
    await service.list();
    clock.advance(29_000);
    await service.list();
    expect(probes()).toBe(1);
    clock.advance(2_000);
    await service.list();
    expect(probes()).toBe(2);
  });

  it("moves the answered time only for up and degraded", async () => {
    let next: ConnectorHealth["status"] = "up";
    const { service, clock } = rig(() =>
      Promise.resolve({
        status: next,
        checkedAt: "x",
        detail: `phrase ${next}`,
      }),
    );
    const answeredAt = clock.now().toISOString();
    await service.list();
    clock.advance(60_000);
    next = "down";
    const [down] = await service.list();
    expect(down).toMatchObject({ status: "down", answeredAt });
    expect(down?.checkedAt).toBe(clock.now().toISOString());
    clock.advance(60_000);
    next = "degraded";
    const [degraded] = await service.list();
    expect(degraded?.answeredAt).toBe(clock.now().toISOString());
  });

  it("reports not checked yet as unknown with null times", () => {
    const summary: ConnectorSummary = summaryOf(
      { id: "offline", label: "Offline", mock: true, writable: false },
      "synthetic",
      [],
      null,
    );
    expect(summary).toMatchObject({
      status: "unknown",
      detail: null,
      checkedAt: null,
      answeredAt: null,
    });
  });

  it("survives a probe that throws and says only a fixed phrase", async () => {
    const { service } = rig(() =>
      Promise.reject(
        new Error("https://secret-host.example.test/token failed"),
      ),
    );
    const [summary] = await service.list();
    expect(summary).toMatchObject({
      status: "down",
      detail: CHECK_COULD_NOT_RUN,
    });
    expect(JSON.stringify(summary)).not.toContain("secret-host");
  });

  it("shares a look between callers that arrive while it runs", async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { service, probes } = rig(async () => {
      await gate;
      return { status: "up", checkedAt: "x", detail: "fine" };
    });
    const together = Promise.all([service.list(), service.list()]);
    open();
    await together;
    expect(probes()).toBe(1);
  });

  it("writes one audit event for a check a person asked for, and none for a read", async () => {
    const { service, events } = rig();
    await service.list();
    expect(events).toEqual([]);
    const summary = await service.check("business-central", user, info);
    expect(summary.status).toBe("up");
    expect(events).toEqual([
      expect.objectContaining({
        action: "connector.checked",
        entityId: "business-central",
        changes: { status: "up" },
      }),
    ]);
  });

  it("a check of an unknown key is not found, and is audited as refused", async () => {
    const { service, events, probes } = rig();
    await expect(service.check("nope", user, info)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(probes()).toBe(0);
    expect(events).toEqual([
      expect.objectContaining({
        action: "connector.check.refused",
        entityId: "nope",
        changes: { reason: "unknown-key" },
      }),
    ]);
  });

  it("sets the gauge to one for the current status and zero for the others, labelled with the id alone", async () => {
    const { service, metrics } = rig();
    await service.list();
    const text = await metrics.render();
    const lines = text
      .split("\n")
      .filter((line) => line.startsWith("orderpilot_connector_status{"));
    expect(lines.sort()).toEqual([
      'orderpilot_connector_status{connector="business-central",status="degraded"} 0',
      'orderpilot_connector_status{connector="business-central",status="down"} 0',
      'orderpilot_connector_status{connector="business-central",status="up"} 1',
    ]);
  });
});

describe("the summary says whether a connector writes", () => {
  it("is after-approval for a writable connector and none for one that is not", () => {
    const of = (writable: boolean) =>
      summaryOf(
        {
          id: "business-central",
          label: "Business Central",
          mock: true,
          writable,
        },
        "business-central",
        [],
        null,
      ).writes;
    expect(of(true)).toBe("after-approval");
    expect(of(false)).toBe("none");
  });
});
