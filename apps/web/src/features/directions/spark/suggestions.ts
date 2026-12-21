/** A question Spark can really be asked here. Its words are in the locale file under `empty.<id>`. */
export type SuggestionId = "stock" | "waiting";

/**
 * The questions offered to a role. Every tool Spark has reads orders, so a
 * role that may not read them is offered none: its question would only be
 * refused. A sales question is not offered until Spark has a tool for sales
 * (it would be answered with what Spark cannot do).
 */
export function suggestionsFor(
  canReadOrders: boolean,
): readonly SuggestionId[] {
  return canReadOrders ? ["stock", "waiting"] : [];
}
