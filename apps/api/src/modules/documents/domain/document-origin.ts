import type { DataOrigin } from "@orderpilot/shared";

/**
 * Where the text of a document comes from, as the data rule sees it, decided on
 * the server (ADR 0079). It is synthetic only when the deployment says its data
 * is (`DATA_ORIGIN`, exactly "synthetic") AND the person stated this file is
 * synthetic demo data. Anything else is real, and area 4's policy then refuses
 * real data for every provider, the Mock AI too.
 *
 * Nothing the request carries decides it: a header, a query or a body field
 * named origin changes nothing, because this takes two values and neither is
 * from the request.
 */
export function documentOriginOf(
  configuredOrigin: DataOrigin,
  attested: boolean,
): DataOrigin {
  return configuredOrigin === "synthetic" && attested ? "synthetic" : "real";
}
