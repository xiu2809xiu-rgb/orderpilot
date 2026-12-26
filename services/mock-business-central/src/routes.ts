import { isGuid } from "./ids.js";
import { notFound } from "./errors.js";
import {
  isCollection,
  isLineCollection,
  LINE_PARENTS,
  type CollectionName,
} from "./store.js";

/** Where a path points. API v2.0 names a record by its id in brackets: `customers(<guid>)`. */
export type Route =
  | { kind: "companies"; id: string | null }
  | {
      kind: "collection";
      /** The company in the path: only the one company exists. */
      companyId: string;
      name: CollectionName;
      id: string | null;
      /** Set when the path went through a document: `purchaseOrders(<guid>)/purchaseOrderLines`. */
      parentId: string | null;
    }
  | { kind: "action"; companyId: string; id: string };

export const RECEIVE_ACTION = "Microsoft.NAV.receiveAndInvoice";

interface Segment {
  name: string;
  id: string | null;
}

function segmentOf(text: string): Segment {
  const match = /^([A-Za-z][A-Za-z0-9.]*)(?:\(([^()]*)\))?$/u.exec(text);
  if (!match?.[1])
    throw notFound(`The path segment ${text} is not a resource.`);
  const id = match[2] ?? null;
  if (id !== null && !isGuid(id)) {
    throw notFound(
      `The key ${id} is not an id. API v2.0 names a record by its id.`,
    );
  }
  return { name: match[1], id };
}

/** `path` is the part after `/api/v2.0/`. */
export function resolveRoute(path: string): Route {
  const [first, second, third, fourth, ...rest] = path
    .split("/")
    .filter(Boolean)
    .map(segmentOf);
  if (first?.name !== "companies" || rest.length > 0) {
    throw notFound("This mock has no such route.");
  }
  if (!second) return { kind: "companies", id: first.id };
  if (first.id === null) throw notFound("A company is named by its id.");
  if (third?.name === RECEIVE_ACTION) {
    if (second.name === "purchaseOrders" && second.id && !fourth) {
      return { kind: "action", companyId: first.id, id: second.id };
    }
    throw notFound("This action is not on that resource.");
  }
  if (!isCollection(second.name)) {
    throw notFound(`This mock has no resource ${second.name}.`);
  }
  if (!third) {
    return {
      kind: "collection",
      companyId: first.id,
      name: second.name,
      id: second.id,
      parentId: null,
    };
  }
  const child = third.name;
  if (
    !isLineCollection(child) ||
    LINE_PARENTS[child] !== second.name ||
    !second.id ||
    fourth
  ) {
    throw notFound(`${second.name} has no ${child}.`);
  }
  return {
    kind: "collection",
    companyId: first.id,
    name: child,
    id: third.id,
    parentId: second.id,
  };
}
