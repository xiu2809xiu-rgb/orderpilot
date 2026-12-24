import { ApiError, badRequest, notFound } from "./errors.js";
import { COMPANY_FIELDS, FIELDS } from "./fields.js";
import {
  checkFields,
  matches,
  pageOf,
  parseListQuery,
  DEFAULT_PAGE_SIZE,
  type Row,
} from "./odata.js";
import { MOCK_LABEL } from "./records-master.js";
import type { Route } from "./routes.js";
import {
  isLineCollection,
  type CollectionName,
  type MockStore,
} from "./store.js";
import {
  customerCreateSchema,
  customerPatchSchema,
  purchaseLineCreateSchema,
  purchaseLinePatchSchema,
  purchaseOrderCreateSchema,
  purchaseOrderPatchSchema,
  vendorCreateSchema,
  vendorPatchSchema,
} from "./writes.js";
import type { ZodType } from "zod";

export interface Request {
  method: string;
  /** The path with its query, to build the next link from. */
  path: string;
  params: URLSearchParams;
  /** The origin the client used, such as `http://mock-business-central:8090`. */
  origin: string;
  body: unknown;
  ifMatch: string | undefined;
}

export interface Answer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

const label = { "@mock.label": MOCK_LABEL };

function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    throw badRequest(`Bad Request - ${issues}`);
  }
  return parsed.data;
}

function listAnswer(
  rows: readonly Row[],
  fields: readonly string[],
  req: Request,
  pageSize: number,
): Answer {
  const query = parseListQuery(req.params);
  if (query.filter) checkFields(query.filter, new Set(fields));
  const kept = query.filter
    ? rows.filter((row) => matches(row, query.filter ?? []))
    : rows;
  const page = pageOf(kept, query, pageSize);
  const body: Record<string, unknown> = { ...label, value: page.rows };
  if (page.next) {
    const next = new URLSearchParams(req.params);
    next.set("$skip", String(page.next.skip));
    if (page.next.top === undefined) next.delete("$top");
    else next.set("$top", String(page.next.top));
    body["@odata.nextLink"] =
      `${req.origin}${req.path.split("?")[0] ?? ""}?${[...next].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
  }
  return { status: 200, body };
}

const one = (row: Row, status = 200): Answer => ({
  status,
  body: { ...label, ...row },
});

function methodNotAllowed(allow: string): ApiError {
  return new ApiError(
    405,
    "BadRequest_MethodNotAllowed",
    `This resource allows ${allow}.`,
    allow,
  );
}

const WRITABLE: readonly CollectionName[] = [
  "customers",
  "vendors",
  "purchaseOrders",
  "purchaseOrderLines",
];

/** The write paths API v2.0 has, and no others. */
function write(
  store: MockStore,
  route: Extract<Route, { kind: "collection" }>,
  req: Request,
): Answer {
  const { name, id } = route;
  const isPost = req.method === "POST";
  if (name === "customers") {
    if (isPost && id === null) {
      return one(
        store.createPartner(name, parseBody(customerCreateSchema, req.body)),
        201,
      );
    }
    if (req.method === "PATCH" && id !== null) {
      return one(
        store.patchRow(
          name,
          id,
          req.ifMatch,
          parseBody(customerPatchSchema, req.body),
        ),
      );
    }
  }
  if (name === "vendors") {
    if (isPost && id === null) {
      return one(
        store.createPartner(name, parseBody(vendorCreateSchema, req.body)),
        201,
      );
    }
    if (req.method === "PATCH" && id !== null) {
      return one(
        store.patchRow(
          name,
          id,
          req.ifMatch,
          parseBody(vendorPatchSchema, req.body),
        ),
      );
    }
  }
  if (name === "purchaseOrders") {
    if (isPost && id === null) {
      return one(
        store.createPurchaseOrder(
          parseBody(purchaseOrderCreateSchema, req.body),
        ),
        201,
      );
    }
    if (req.method === "PATCH" && id !== null) {
      return one(
        store.patchRow(
          name,
          id,
          req.ifMatch,
          parseBody(purchaseOrderPatchSchema, req.body),
        ),
      );
    }
  }
  if (name === "purchaseOrderLines") {
    if (isPost && id === null && route.parentId !== null) {
      return one(
        store.createPurchaseLine(
          route.parentId,
          parseBody(purchaseLineCreateSchema, req.body),
        ),
        201,
      );
    }
    if (req.method === "PATCH" && id !== null) {
      return one(
        store.patchPurchaseLine(
          route.parentId,
          id,
          req.ifMatch,
          parseBody(purchaseLinePatchSchema, req.body),
        ),
      );
    }
  }
  throw methodNotAllowed(WRITABLE.includes(name) ? "GET, POST, PATCH" : "GET");
}

export function handle(
  store: MockStore,
  route: Route,
  req: Request,
  pageSize = DEFAULT_PAGE_SIZE,
): Answer {
  if (route.kind !== "companies" && route.companyId !== store.company().id) {
    throw notFound(`The company ${route.companyId} does not exist.`);
  }
  if (route.kind === "action") {
    if (req.method !== "POST") throw methodNotAllowed("POST");
    store.receiveAndInvoice(route.id);
    return { status: 204, body: null };
  }
  if (route.kind === "companies") {
    if (req.method !== "GET") throw methodNotAllowed("GET");
    const company = store.company();
    if (route.id === null)
      return listAnswer([company], COMPANY_FIELDS, req, pageSize);
    if (route.id !== company.id)
      throw notFound(`The company ${route.id} does not exist.`);
    return one(company);
  }
  if (req.method !== "GET") return write(store, route, req);
  const { name, id, parentId } = route;
  if (id !== null) {
    return one(
      parentId !== null && isLineCollection(name)
        ? store.line(name, parentId, id)
        : store.find(name, id),
    );
  }
  const rows =
    parentId !== null && isLineCollection(name)
      ? store.lines(name, parentId)
      : store.rows(name);
  return listAnswer(rows, FIELDS[name], req, pageSize);
}
