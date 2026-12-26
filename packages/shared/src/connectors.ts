import { z } from "zod";
import { dataEnvelope } from "./envelope.js";

/**
 * What the connectors page and its route show. A summary holds names, a
 * source, a health word and times: never a URL, a key, a company or a tenant,
 * which stay in the environment of the API.
 */
export const connectorSourceSchema = z.enum(["synthetic", "business-central"]);
export type ConnectorSource = z.infer<typeof connectorSourceSchema>;

/** `unknown` until the first check has run. */
export const connectorStatusSchema = z.enum([
  "up",
  "degraded",
  "down",
  "unknown",
]);
export type ConnectorStatus = z.infer<typeof connectorStatusSchema>;

/** Who owns a kind of record: read through the connector, or OrderPilot's own synthetic set. */
export const connectorKindSchema = z.object({
  kind: z.string().min(1),
  owner: z.enum(["connector", "synthetic"]),
});
export type ConnectorKind = z.infer<typeof connectorKindSchema>;

export const connectorSummarySchema = z.object({
  /** The connector's id, such as `offline` or `business-central`. */
  key: z.string().min(1),
  label: z.string().min(1),
  source: connectorSourceSchema,
  mock: z.boolean(),
  /** Whether the connector writes at all, and then only after a preview and an approval. */
  writes: z.enum(["after-approval", "none"]),
  status: connectorStatusSchema,
  /** A fixed phrase, or null before any check. */
  detail: z.string().nullable(),
  /** The last check, as an ISO time. */
  checkedAt: z.string().nullable(),
  /** The last check that got a usable answer (up or degraded), as an ISO time. */
  answeredAt: z.string().nullable(),
  kinds: z.array(connectorKindSchema),
});
export type ConnectorSummary = z.infer<typeof connectorSummarySchema>;

export const connectorListResponseSchema = dataEnvelope(
  z.array(connectorSummarySchema),
);
export const connectorResponseSchema = dataEnvelope(connectorSummarySchema);

/**
 * The connector's key in a path: lower-case letters, digits and hyphens, so a
 * control character or markup never reaches the audit trail, a log or a query.
 */
export const connectorKeyParamsSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
});
