import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AS_OF, createSyntheticDataset } from "@orderpilot/synthetic-data";
import { createMockServer } from "./server.js";
import { MockStore } from "./store.js";

export const CLIENT_ID = "test-client";
export const CLIENT_SECRET = "test-secret-not-real";

export interface Harness {
  server: Server;
  base: string;
  token: string;
  companyId: string;
  /** The seed and the date every test pins, so the records can be compared with the dataset. */
  dataset: ReturnType<typeof createSyntheticDataset>;
  close: () => Promise<void>;
}

export async function startHarness(
  pageSize?: number,
  /** Changes the dataset before the store is made from it, to set up a case the seed lacks. */
  tweak?: (dataset: ReturnType<typeof createSyntheticDataset>) => void,
): Promise<Harness> {
  const dataset = createSyntheticDataset({ referenceDate: AS_OF });
  tweak?.(dataset);
  const server = createMockServer({
    store: new MockStore(dataset),
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    ...(pageSize === undefined ? {} : { pageSize }),
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const tokenAnswer = await fetch(`${base}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    }),
  });
  const { access_token: token } = (await tokenAnswer.json()) as {
    access_token: string;
  };
  const companies = await fetch(`${base}/api/v2.0/companies`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { value } = (await companies.json()) as { value: { id: string }[] };
  const companyId = value[0]?.id ?? "";
  return {
    server,
    base,
    token,
    companyId,
    dataset,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => {
          done();
        });
      }),
  };
}

export interface Reply<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
}

export class Client {
  constructor(private readonly h: Harness) {}

  url(path: string): string {
    return `${this.h.base}/api/v2.0/companies(${this.h.companyId})/${path}`;
  }

  async send<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply<T>> {
    const res = await fetch(path.startsWith("http") ? path : this.url(path), {
      method,
      headers: {
        Authorization: `Bearer ${this.h.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      body: (text === "" ? null : JSON.parse(text)) as T,
    };
  }

  get<T = Record<string, unknown>>(path: string): Promise<Reply<T>> {
    return this.send<T>("GET", path);
  }

  /** Every row of a list, following the next links as a client must. */
  async all(path: string): Promise<Record<string, unknown>[]> {
    const rows: Record<string, unknown>[] = [];
    let next: string | undefined = this.url(path);
    while (next) {
      const page: Reply<{
        value: Record<string, unknown>[];
        "@odata.nextLink"?: string;
      }> = await this.send("GET", next);
      rows.push(...page.body.value);
      next = page.body["@odata.nextLink"];
    }
    return rows;
  }
}
