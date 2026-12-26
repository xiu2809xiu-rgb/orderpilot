import type { DataOrigin } from "@orderpilot/shared";

/**
 * Where the facts of a draft come from, as the data rule sees it, decided on
 * the server and never by the request (ADR 0079, ADR 0104). It is synthetic
 * only when the deployment says its data is, in exactly that word. Anything
 * else is real, and area 4's policy then refuses every provider, the Mock AI
 * too, before anything is sent.
 */
export function draftOriginOf(configured: DataOrigin): DataOrigin {
  return configured === "synthetic" ? "synthetic" : "real";
}
