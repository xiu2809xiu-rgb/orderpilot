import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

export interface StubRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

export type StubHandler = (
  req: StubRequest,
  res: ServerResponse,
  raw: IncomingMessage,
) => void;

/**
 * A loopback HTTP server for client tests. It records every request, how many
 * were in flight at once, and which responses were closed by the client.
 */
export class HttpStub {
  readonly requests: StubRequest[] = [];
  maxInFlight = 0;
  closedByClient = 0;
  private inFlight = 0;
  private readonly server: Server;
  private handler: StubHandler = (_req, res) => {
    res.writeHead(404).end();
  };
  base = "";

  constructor() {
    this.server = createServer((raw, res) => {
      const chunks: Buffer[] = [];
      raw.on("data", (chunk: Buffer) => chunks.push(chunk));
      raw.on("end", () => {
        const req: StubRequest = {
          method: raw.method ?? "",
          url: raw.url ?? "",
          headers: raw.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        };
        this.requests.push(req);
        this.inFlight += 1;
        this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
        let finished = false;
        res.on("finish", () => {
          finished = true;
        });
        res.on("close", () => {
          this.inFlight -= 1;
          if (!finished) this.closedByClient += 1;
        });
        this.handler(req, res, raw);
      });
    });
  }

  async start(handler?: StubHandler): Promise<this> {
    if (handler) this.handler = handler;
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    this.base = `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
    return this;
  }

  on(handler: StubHandler): void {
    this.handler = handler;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((done) => {
      this.server.close(() => {
        done();
      });
    });
  }
}

/**
 * Answers with JSON. It returns the response, not nothing, so a handler can
 * write `return json(...)` to answer and stop.
 */
export function json(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): ServerResponse {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  return res.end(JSON.stringify(body));
}
