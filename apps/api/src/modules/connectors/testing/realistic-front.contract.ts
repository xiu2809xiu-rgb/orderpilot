import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

export type RowRewrite = (
  row: Record<string, unknown>,
) => Record<string, unknown>;

interface Fault {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * A server in front of the mock that behaves more like a real tenant, so a
 * contract test can fail on what the mock ignores (critique 4). It:
 * - serves the token endpoint at `/<tenant>/oauth2/v2.0/token` only, and
 *   refuses a form with no scope;
 * - writes `expires_in` as a string;
 * - serves the API at `/v2.0/<tenant>/<environment>/api/v2.0/...` only;
 * - answers a next link in the `$skiptoken` form, opaque base64, which the mock
 *   itself refuses, and turns an incoming `$skiptoken` back into `$skip`/`$top`;
 * - records every request, and can fail, drop, hang or inflate an answer.
 */
export class RealisticFront {
  readonly requests: RecordedRequest[] = [];
  base = "";
  private server: Server | null = null;
  private failures: Fault[] = [];
  private tokenFailures: Fault[] = [];
  private dropTokens = 0;
  private inFlight = 0;
  private peak = 0;
  private hangs = 0;
  private oversized = false;
  private readonly unfiltered = new Set<string>();
  private readonly held = new Set<ServerResponse>();
  private readonly rewrites = new Map<string, RowRewrite>();

  constructor(
    private readonly upstream: string,
    readonly tenant = "contoso.example.test",
    readonly environment = "Sandbox",
  ) {}

  get apiUrl(): string {
    return `${this.base}/v2.0/${this.tenant}/${this.environment}/api/v2.0`;
  }

  get tokenUrl(): string {
    return `${this.base}/${this.tenant}/oauth2/v2.0/token`;
  }

  /** The most API requests that were being answered at once since the last `resetPeak()`. */
  get peakConcurrency(): number {
    return this.peak;
  }

  resetPeak(): void {
    this.peak = this.inFlight;
  }

  /** The next `n` API requests get this status and an empty JSON body. */
  failNext(
    n: number,
    status: number,
    headers: Record<string, string> = {},
  ): void {
    for (let i = 0; i < n; i += 1) this.failures.push({ status, headers });
  }

  failTokenNext(n: number, status: number): void {
    for (let i = 0; i < n; i += 1)
      this.tokenFailures.push({ status, headers: {} });
  }

  /**
   * Changes every row of one resource on its way out, for a case the mock
   * cannot make: a tenant whose customers lack a custom field, for instance.
   */
  rewriteRows(resource: string, change: RowRewrite): void {
    this.rewrites.set(resource, change);
  }

  /**
   * A tenant that ignores `$filter` on these resources (OData allows a service
   * to): the mock applies the filter itself, so without this hook a test cannot
   * tell whether the adapter also checks what it gets back.
   */
  ignoreFilterOn(...resources: string[]): void {
    for (const resource of resources) this.unfiltered.add(resource);
  }

  /** Back to a tenant that applies every filter. */
  honourAllFilters(): void {
    this.unfiltered.clear();
  }

  /** The next token request has its connection cut. */
  dropTokenNext(): void {
    this.dropTokens += 1;
  }

  /** The next `n` API requests are never answered. */
  hangNext(n: number): void {
    this.hangs += n;
  }

  /** The next API answer is a 6 MiB body. */
  oversize(): void {
    this.oversized = true;
  }

  async start(): Promise<this> {
    const server = createServer((req, res) => {
      void this.handle(req, res);
    });
    this.server = server;
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    this.base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    return this;
  }

  async stop(): Promise<void> {
    for (const res of this.held) res.destroy();
    this.server?.closeAllConnections();
    await new Promise<void>((done) => {
      this.server?.close(() => {
        done();
      });
    });
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const body = await readText(req);
    const url = new URL(req.url ?? "/", this.base);
    this.requests.push({
      method: req.method ?? "",
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: req.headers,
      body,
    });
    try {
      if (url.pathname === `/${this.tenant}/oauth2/v2.0/token`) {
        await this.token(req, res, body);
      } else if (url.pathname.startsWith(this.apiPrefix())) {
        this.inFlight += 1;
        this.peak = Math.max(this.peak, this.inFlight);
        try {
          await this.api(req, res, url, body);
        } finally {
          this.inFlight -= 1;
        }
      } else {
        send(res, 404, { error: { code: "NotFound" } });
      }
    } catch {
      res.destroy();
    }
  }

  private apiPrefix(): string {
    return `/v2.0/${this.tenant}/${this.environment}/api/v2.0/`;
  }

  private async token(
    req: IncomingMessage,
    res: ServerResponse,
    body: string,
  ): Promise<void> {
    if (req.method !== "POST") {
      send(res, 405, {});
      return;
    }
    if (this.dropTokens > 0) {
      this.dropTokens -= 1;
      res.destroy();
      return;
    }
    const fault = this.tokenFailures.shift();
    if (fault) {
      send(
        res,
        fault.status,
        { error: "temporarily_unavailable" },
        fault.headers,
      );
      return;
    }
    // The real endpoint refuses a client credentials request with no scope.
    if (!new URLSearchParams(body).has("scope")) {
      send(res, 400, {
        error: "invalid_request",
        error_description: "scope is required",
      });
      return;
    }
    const answer = await fetch(`${this.upstream}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const json = (await answer.json()) as Record<string, unknown>;
    if (typeof json.expires_in === "number")
      json.expires_in = String(json.expires_in);
    send(res, answer.status, json);
  }

  private async api(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    body: string,
  ): Promise<void> {
    if (this.hangs > 0) {
      this.hangs -= 1;
      this.held.add(res);
      return;
    }
    const fault = this.failures.shift();
    if (fault) {
      send(res, fault.status, {}, fault.headers);
      return;
    }
    if (this.oversized) {
      this.oversized = false;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(`{"value":[],"pad":"${"a".repeat(6 * 1024 * 1024)}"}`);
      return;
    }
    const rest = url.pathname.slice(this.apiPrefix().length);
    const query = new URLSearchParams(url.searchParams);
    const token = query.get("$skiptoken");
    if (token !== null) {
      query.delete("$skiptoken");
      const paging = JSON.parse(
        Buffer.from(token, "base64url").toString("utf8"),
      ) as {
        skip: number;
        top: number | null;
      };
      query.set("$skip", String(paging.skip));
      if (paging.top !== null) query.set("$top", String(paging.top));
    }
    if (this.unfiltered.has(rest.split("/")[1]?.split("?")[0] ?? ""))
      query.delete("$filter");
    const target = `${this.upstream}/api/v2.0/${rest}${query.size > 0 ? `?${query.toString()}` : ""}`;
    const method = req.method ?? "GET";
    const forwarded: Record<string, string> = {
      authorization: req.headers.authorization ?? "",
    };
    for (const name of ["content-type", "if-match"]) {
      const value = req.headers[name];
      if (typeof value === "string") forwarded[name] = value;
    }
    const answer = await fetch(target, {
      method,
      headers: forwarded,
      ...(method === "GET" || method === "HEAD" ? {} : { body }),
    });
    const answered = await answer.text();
    // A 204 has no body: relay the status as it is, as a real tenant does for an action.
    if (answered === "") {
      res.writeHead(answer.status);
      res.end();
      return;
    }
    const json = JSON.parse(answered) as Record<string, unknown>;
    const change = this.rewrites.get(rest.split("/")[1]?.split("?")[0] ?? "");
    if (change !== undefined && Array.isArray(json.value)) {
      json.value = (json.value as Record<string, unknown>[]).map(change);
    }
    const next = json["@odata.nextLink"];
    if (typeof next === "string")
      json["@odata.nextLink"] = this.skiptokenLink(next);
    send(res, answer.status, json);
  }

  /** The mock's `$skip`/`$top` link, as an opaque `$skiptoken` under this front's own prefix. */
  private skiptokenLink(link: string): string {
    const from = new URL(link);
    const params = new URLSearchParams(from.searchParams);
    const skip = Number(params.get("$skip") ?? "0");
    const topText = params.get("$top");
    params.delete("$skip");
    params.delete("$top");
    const token = Buffer.from(
      JSON.stringify({ skip, top: topText === null ? null : Number(topText) }),
    ).toString("base64url");
    params.set("$skiptoken", token);
    const path = from.pathname.slice("/api/v2.0/".length);
    // As the real service writes it: `$skiptoken` with a literal dollar sign.
    const text = [...params]
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join("&");
    return `${this.apiUrl}/${path}?${text}`;
  }
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

async function readText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
