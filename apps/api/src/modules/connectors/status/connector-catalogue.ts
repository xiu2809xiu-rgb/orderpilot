import type {
  ConnectorKind,
  ConnectorSource,
  ConnectorStatus,
  ConnectorSummary,
} from "@orderpilot/shared";
import { BUSINESS_CENTRAL_ID } from "../business-central/business-central-connector.js";
import { OFFLINE_CONNECTOR_ID } from "../offline/offline-connector.js";
import { RECORD_KINDS, type RecordKind } from "../domain/system-connector.js";

/**
 * Which source each connector id is. The id is the only identity a connector
 * has, and the status files may not read the environment, so the map is a
 * constant, and a test says every connector the factory builds has an entry.
 */
export const SOURCE_OF_CONNECTOR: Readonly<Record<string, ConnectorSource>> = {
  [OFFLINE_CONNECTOR_ID]: "synthetic",
  [BUSINESS_CENTRAL_ID]: "business-central",
};

/** OrderPilot's own concepts: they stay on the synthetic set whatever the source. */
export const APP_OWNED_KINDS = [
  "salesOrders",
  "purchaseOrders",
  "sprs",
  "lastAgreedPrices",
  "itemSales",
] as const;

/**
 * Who owns each kind, so the hybrid is plain on the page: with Business
 * Central the five record kinds are read through the connector and the five
 * app-owned kinds are still synthetic; with the offline connector everything
 * is. A constant table in code, not data from the system.
 */
export function kindsOf(
  source: ConnectorSource,
  supports: (kind: RecordKind) => boolean,
): ConnectorKind[] {
  const owner = source === "business-central" ? "connector" : "synthetic";
  return [
    ...RECORD_KINDS.filter(supports).map((kind) => ({ kind, owner }) as const),
    ...APP_OWNED_KINDS.map((kind) => ({ kind, owner: "synthetic" }) as const),
  ];
}

export interface StoredCheck {
  readonly lastStatus: string | null;
  readonly lastDetail: string | null;
  readonly lastCheckedAt: Date | null;
  readonly lastAnsweredAt: Date | null;
}

const KNOWN: readonly ConnectorStatus[] = ["up", "degraded", "down"];

/** What the page shows: the live connector's facts with the stored times, `unknown` before any check. */
export function summaryOf(
  connector: { id: string; label: string; mock: boolean; writable: boolean },
  source: ConnectorSource,
  kinds: ConnectorKind[],
  stored: StoredCheck | null,
): ConnectorSummary {
  const status = KNOWN.find((s) => s === stored?.lastStatus) ?? "unknown";
  return {
    key: connector.id,
    label: connector.label,
    source,
    mock: connector.mock,
    writes: connector.writable ? "after-approval" : "none",
    status,
    detail: status === "unknown" ? null : (stored?.lastDetail ?? null),
    checkedAt: stored?.lastCheckedAt?.toISOString() ?? null,
    answeredAt: stored?.lastAnsweredAt?.toISOString() ?? null,
    kinds,
  };
}
