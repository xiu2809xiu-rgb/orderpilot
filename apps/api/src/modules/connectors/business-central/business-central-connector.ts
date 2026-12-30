import { z } from "zod";
import type { Clock } from "../../../common/clock.js";
import type {
  ConnectorHealth,
  RecordKind,
  RecordQuery,
  RecordsOf,
  RecordsTogether,
} from "../domain/system-connector.js";
import type { StockLevelRecord } from "../domain/records.js";
import {
  WriteFailure,
  type WritableConnector,
  type WriteResult,
} from "../domain/writable-connector.js";
import {
  isIssued,
  type ApprovedWrite,
} from "../writes/domain/approved-write.js";
import { previewHashOf } from "../writes/domain/write-preview.js";
import { distinctInOrder, onlyRequested } from "../domain/stock-selection.js";
import { ConnectorError, RECORD_KINDS } from "../domain/system-connector.js";
import {
  OperationBudget,
  systemRuntime,
  type ConnectorRuntime,
} from "../http/connector-runtime.js";
import {
  DEFAULT_MAX_BODY_BYTES,
  JsonHttpClient,
  nestConnectorLog,
  type ConnectorLog,
} from "../http/json-client.js";
import { TokenProvider } from "./business-central-auth.js";
import {
  bankAccountOf,
  bankAccountWireSchema,
  companyWireSchema,
  customerOf,
  customerWireSchema,
  itemCardOf,
  itemWireSchema,
  purchaseLineWireSchema,
  salesLineWireSchema,
  vendorOf,
  vendorWireSchema,
  type ItemWire,
} from "./business-central-mapping.js";
import type { BusinessCentralSettings } from "./business-central-settings.js";
import { stockLevelsOf } from "./business-central-stock.js";
import {
  failureOf,
  receivePurchaseOrder,
  writeCustomer,
  writePurchaseOrder,
  type WriteContext,
} from "./business-central-writes.js";
import { isPlainNumber } from "./odata-numbers.js";
import {
  quoteLiteral,
  readAll,
  resourceUrl,
  type PagerContext,
} from "./odata-pager.js";

export const BUSINESS_CENTRAL_ID = "business-central";

export interface BusinessCentralDependencies {
  readonly runtime?: ConnectorRuntime;
  readonly log?: ConnectorLog;
}

/** The health probe is cheap and quick: one attempt, three seconds, remembered for ten. */
const PROBE_MS = 3000;
const PROBE_MEMORY_MS = 10_000;

/** Fixed phrases: never a URL, a name, an id or a secret. */
const DETAIL = {
  up: "Business Central answered",
  auth: "The sign-in was refused",
  timeout: "Business Central did not answer in time",
  company: "The company was not found",
  unexpected: "Business Central answered with something unexpected",
  degraded: "A custom field is missing: see the T-2 checklist",
} as const;

/**
 * At most this many items are read one by one (three requests each, 15 at the
 * ceiling). Measured on the seeded set at page size 100, the whole read is 8
 * data requests, so one by one is cheaper only up to 2 items there; but the
 * whole read grows with the tenant (every item page and every line page) and
 * one by one does not, so the ceiling sits at 5, the length of a typical order.
 * ADR 0102 holds the counts, and a test pins the ceiling.
 */
export const NARROW_STOCK_MOST_ITEMS = 5;

/**
 * The Business Central adapter, read path only. It reads API v2.0 and hands
 * the app records, so a real tenant is a different set of settings and no
 * consumer changes. Nothing here is cached: stock and bank accounts are read
 * fresh each time, and a read's time and concurrency are one budget.
 */
export class BusinessCentralConnector implements WritableConnector {
  readonly id = BUSINESS_CENTRAL_ID;
  readonly label: string;
  readonly mock: boolean;
  // Business Central's own flowfield sums every open sales line, held out or not (ADR 0102).
  readonly stockBasis = "all-open-lines" as const;
  readonly writable = true;

  private readonly runtime: ConnectorRuntime;
  private readonly clock: Clock;
  private readonly client: JsonHttpClient;
  private readonly auth: TokenProvider;
  private company: Promise<string> | null = null;
  private probe: { at: number; result: ConnectorHealth } | null = null;
  private probing: Promise<ConnectorHealth> | null = null;

  constructor(
    private readonly settings: BusinessCentralSettings,
    deps: BusinessCentralDependencies = {},
  ) {
    this.runtime = deps.runtime ?? systemRuntime;
    this.clock = this.runtime.clock;
    this.mock = settings.mock;
    this.label = settings.mock
      ? "Mock Business Central (Synthetic demo data)"
      : "Business Central";
    this.client = new JsonHttpClient(
      this.runtime,
      {
        connectorId: BUSINESS_CENTRAL_ID,
        timeoutMs: settings.timeoutMs,
        maxAttempts: settings.maxAttempts,
        maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
      },
      deps.log ?? nestConnectorLog,
    );
    this.auth = new TokenProvider(settings, this.client, this.runtime);
  }

  supports(kind: RecordKind): boolean {
    return RECORD_KINDS.includes(kind);
  }

  async read<K extends RecordKind>(
    kind: K,
    query: RecordQuery = {},
  ): Promise<RecordsOf<K>> {
    const answer = await this.readKinds([kind], query);
    return answer[kind];
  }

  readTogether<K extends RecordKind>(
    kinds: readonly K[],
  ): Promise<RecordsTogether<K>> {
    return this.readKinds(kinds, {});
  }

  private async readKinds<K extends RecordKind>(
    kinds: readonly K[],
    query: RecordQuery,
  ): Promise<RecordsTogether<K>> {
    for (const kind of kinds) {
      if (!this.supports(kind)) throw new ConnectorError("unsupported", false);
    }
    // One budget for the whole call: its deadline covers every page of every kind.
    const budget = new OperationBudget(
      this.runtime,
      this.settings.operationDeadlineMs,
    );
    const answer: { [P in RecordKind]?: RecordsOf<P> } = {};
    // Cards are read once, and both `items` and the stock join use them.
    let cards: readonly ItemWire[] | null = null;
    const itemRows = async (): Promise<readonly ItemWire[]> =>
      (cards ??= await this.list(budget, "items", itemWireSchema));
    for (const kind of kinds) {
      switch (kind) {
        case "items":
          answer.items = (await itemRows()).map(itemCardOf);
          break;
        case "customers":
          answer.customers = (
            await this.list(budget, "customers", customerWireSchema)
          ).map(customerOf);
          break;
        case "vendors":
          answer.vendors = (
            await this.list(budget, "vendors", vendorWireSchema)
          ).map(vendorOf);
          break;
        case "vendorBankAccounts":
          answer.vendorBankAccounts = await this.bankAccounts(budget, query);
          break;
        case "stockLevels":
          answer.stockLevels =
            query.itemNos === undefined
              ? await this.stock(budget, await itemRows())
              : await this.stockOfItems(budget, query.itemNos, itemRows);
          break;
      }
    }
    return answer as RecordsTogether<K>;
  }

  private async bankAccounts(budget: OperationBudget, query: RecordQuery) {
    const { vendorNo } = query;
    if (vendorNo === undefined) {
      return (
        await this.list(budget, "vendorBankAccounts", bankAccountWireSchema)
      ).map(bankAccountOf);
    }
    // A number that cannot be a vendor's matches nothing, and no request is made for it.
    if (!isPlainNumber(vendorNo)) return [];
    const filter = `vendorNumber eq ${quoteLiteral(vendorNo)}`;
    return (
      await this.list(
        budget,
        "vendorBankAccounts",
        bankAccountWireSchema,
        filter,
      )
    ).map(bankAccountOf);
  }

  /**
   * The stock of a few items without reading the whole company: per item its
   * card and then its open lines, three requests at most and one when the card
   * is absent. Above the ceiling the whole read is cheaper, so it is read and
   * filtered. A number that is not plain is absent and costs no request.
   */
  private async stockOfItems(
    budget: OperationBudget,
    itemNos: readonly string[],
    wholeItems: () => Promise<readonly ItemWire[]>,
  ) {
    const wanted = distinctInOrder(itemNos).filter(isPlainNumber);
    if (wanted.length === 0) return [];
    if (wanted.length > NARROW_STOCK_MOST_ITEMS) {
      return onlyRequested(
        await this.stock(budget, await wholeItems()),
        wanted,
      );
    }
    const levels: StockLevelRecord[] = [];
    for (const no of wanted) {
      const cards = await budget.gate.run(() =>
        this.list(
          budget,
          "items",
          itemWireSchema,
          `number eq ${quoteLiteral(no)}`,
        ),
      );
      // A tenant may ignore the filter, so the number is checked again here.
      const card = cards.find((c) => c.number === no);
      if (card === undefined) continue;
      levels.push(...(await this.stock(budget, [card], no)));
    }
    return levels;
  }

  /** The sales and purchase lines run together through the gate: two at once, one after a 429. */
  private async stock(
    budget: OperationBudget,
    items: readonly ItemWire[],
    onlyItemNo?: string,
  ) {
    const itemLines =
      onlyItemNo === undefined
        ? "lineType eq 'Item'"
        : `lineType eq 'Item' and lineObjectNumber eq ${quoteLiteral(onlyItemNo)}`;
    const [salesLines, purchaseLines] = await settleAll([
      () =>
        budget.gate.run(() =>
          this.list(budget, "salesOrderLines", salesLineWireSchema, itemLines),
        ),
      () =>
        budget.gate.run(() =>
          this.list(
            budget,
            "purchaseOrderLines",
            purchaseLineWireSchema,
            itemLines,
          ),
        ),
    ] as const);
    return stockLevelsOf({
      items,
      salesLines,
      purchaseLines,
    });
  }

  private pager(budget: OperationBudget): PagerContext {
    return {
      client: this.client,
      budget,
      auth: this.auth,
      apiUrl: this.settings.apiUrl,
      maxRows: this.settings.maxRows,
    };
  }

  /** One resource of the company, every page. A 404 on the company path re-resolves it once. */
  private async list<T>(
    budget: OperationBudget,
    resource: string,
    schema: z.ZodType<T>,
    filter?: string,
  ): Promise<T[]> {
    const attempt = async (): Promise<T[]> => {
      const id = await this.companyId(budget);
      return readAll(
        resourceUrl(this.settings.apiUrl, id, resource, filter),
        schema,
        this.pager(budget),
      );
    };
    try {
      return await attempt();
    } catch (error) {
      if (!isNotFound(error)) throw error;
      this.company = null;
      return attempt();
    }
  }

  /** Found by `name`, not `displayName`, once per connector and shared by concurrent callers. */
  private companyId(budget: OperationBudget): Promise<string> {
    this.company ??= this.findCompany(budget).catch((error: unknown) => {
      this.company = null;
      throw error;
    });
    return this.company;
  }

  private async findCompany(budget: OperationBudget): Promise<string> {
    const companies = await readAll(
      `${this.settings.apiUrl}/companies`,
      companyWireSchema,
      this.pager(budget),
    );
    const found = companies.find((c) => c.name === this.settings.company);
    if (found === undefined)
      throw new ConnectorError("company-not-found", false);
    return found.id;
  }

  /**
   * Makes the one change a grant names. It refuses a grant the gate did not
   * issue, and a command that no longer hashes to the grant's hash, before any
   * request goes out. Nothing here is retried: a write that may have been
   * applied is reported as unknown, never sent again.
   */
  async write(grant: ApprovedWrite): Promise<WriteResult> {
    if (
      !isIssued(grant) ||
      grant.connectorId !== this.id ||
      previewHashOf(this.id, grant.command) !== grant.previewHash
    ) {
      throw new ConnectorError("write-refused", false);
    }
    const budget = new OperationBudget(
      this.runtime,
      this.settings.operationDeadlineMs,
    );
    const { command } = grant;
    let ctx: WriteContext;
    try {
      ctx = await this.writeContext(budget);
    } catch (error) {
      // The sign-in or the company failed: nothing was sent.
      throw new WriteFailure(
        "not-sent",
        null,
        0,
        failureOf(error, null, 0, false).code,
      );
    }
    switch (command.operation) {
      case "customer.create":
        return writeCustomer(ctx, command);
      case "purchase-order.create":
        return writePurchaseOrder(ctx, command);
      case "purchase-order.receive":
        return receivePurchaseOrder(
          ctx,
          command,
          (no) => `number eq ${quoteLiteral(no)}`,
        );
    }
  }

  private async writeContext(budget: OperationBudget): Promise<WriteContext> {
    const id = await this.companyId(budget);
    return {
      companyUrl: `${this.settings.apiUrl}/companies(${encodeURIComponent(id)})`,
      post: async (url, body, schema) =>
        this.client.sendJson("POST", url, body, {
          headers: await signedIn(() => this.auth.headers(budget)),
          schema,
          budget,
          onUnauthorized: () => signedIn(() => this.auth.renew(budget)),
        }),
      readAll: (url, schema) => readAll(url, schema, this.pager(budget)),
    };
  }

  /** Answered from a result kept ten seconds, one probe at a time, so a scrape cannot hammer the token endpoint. */
  health(): Promise<ConnectorHealth> {
    const now = this.clock.now().getTime();
    if (this.probe !== null && now - this.probe.at < PROBE_MEMORY_MS) {
      return Promise.resolve(this.probe.result);
    }
    this.probing ??= this.runProbe().finally(() => {
      this.probing = null;
    });
    return this.probing;
  }

  private async runProbe(): Promise<ConnectorHealth> {
    const result = await this.check();
    this.probe = { at: this.clock.now().getTime(), result };
    return result;
  }

  private async check(): Promise<ConnectorHealth> {
    // One attempt and three seconds for everything under this budget, the token included.
    const budget = new OperationBudget(this.runtime, PROBE_MS, {
      maxAttempts: 1,
      attemptTimeoutMs: PROBE_MS,
    });
    let customersFailed: ConnectorError | null = null;
    try {
      const id = await this.companyId(budget);
      try {
        await this.client.getJson(
          `${resourceUrl(this.settings.apiUrl, id, "customers")}?$top=1`,
          {
            headers: await this.auth.headers(budget),
            schema: z.object({ value: z.array(customerWireSchema) }),
            budget,
            onUnauthorized: () => this.auth.renew(budget),
          },
        );
      } catch (error) {
        if (!(error instanceof ConnectorError)) throw error;
        customersFailed = error;
      }
    } catch (error) {
      return this.report("down", detailOf(error));
    }
    if (customersFailed === null) return this.report("up", DETAIL.up);
    return customersFailed.reason === "bad-shape"
      ? this.report("degraded", DETAIL.degraded)
      : this.report("down", detailOf(customersFailed));
  }

  private report(
    status: ConnectorHealth["status"],
    detail: string,
  ): ConnectorHealth {
    return { status, checkedAt: this.clock.now().toISOString(), detail };
  }
}

/**
 * A sign-in that fails while a write is made sent nothing to the company,
 * whatever stopped it (a refusal, a 503, a dropped connection), so it is always
 * an `auth` failure here. As it came, a 503 from the token endpoint would read
 * as a 503 from the write, which may have been applied.
 */
async function signedIn<T>(signIn: () => Promise<T>): Promise<T> {
  try {
    return await signIn();
  } catch (error) {
    if (!(error instanceof ConnectorError)) throw error;
    throw new ConnectorError("auth", false);
  }
}

function detailOf(error: unknown): string {
  if (!(error instanceof ConnectorError)) return DETAIL.unexpected;
  switch (error.reason) {
    case "auth":
      return DETAIL.auth;
    case "timeout":
    case "network":
      return DETAIL.timeout;
    case "company-not-found":
      return DETAIL.company;
    default:
      return DETAIL.unexpected;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof ConnectorError && error.diagnostic === "status: 404";
}

/** Runs every task, waits for all to finish, and throws the first failure: no work is left running behind it. */
async function settleAll<T extends readonly (() => Promise<unknown>)[]>(
  tasks: T,
): Promise<{ [I in keyof T]: Awaited<ReturnType<T[I]>> }> {
  const results = await Promise.allSettled(tasks.map((task) => task()));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return results.map((r) => (r as PromiseFulfilledResult<unknown>).value) as {
    [I in keyof T]: Awaited<ReturnType<T[I]>>;
  };
}
