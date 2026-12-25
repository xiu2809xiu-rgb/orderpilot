import type { ConnectorStatus } from "@orderpilot/shared";
import type { StatusTone } from "@/components/common";

/** A status is always a word as well as a tone, so it never rests on colour alone. */
export const STATUS_TONE: Record<ConnectorStatus, StatusTone> = {
  up: "success",
  degraded: "warning",
  down: "danger",
  unknown: "neutral",
};

/** The statuses a check can give, as the page words them. */
export const STATUS_KEY: Record<ConnectorStatus, string> = {
  up: "status.up",
  degraded: "status.degraded",
  down: "status.down",
  unknown: "status.unknown",
};
