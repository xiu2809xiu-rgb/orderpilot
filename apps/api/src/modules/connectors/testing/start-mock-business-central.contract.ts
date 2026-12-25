import type { AddressInfo } from "node:net";
import { AS_OF, createSyntheticDataset } from "@orderpilot/synthetic-data";
import type { SyntheticDataset } from "@orderpilot/synthetic-data";
// The mock is not a dependency of the API: its source is imported by path, so
// the API's install, image and exports stay as they are (ADR 0102). The
// `.contract.ts` suffix keeps this file out of the build.
import { createMockServer } from "../../../../../../services/mock-business-central/src/server.js";
import { MockStore } from "../../../../../../services/mock-business-central/src/store.js";

export const MOCK_CLIENT_ID = "test-client-not-real";
export const MOCK_CLIENT_SECRET = "test-secret-not-real";

export interface StartedMock {
  /** `http://127.0.0.1:<port>`: the mock's own paths, `/api/v2.0/...` and `/oauth2/v2.0/token`. */
  readonly base: string;
  readonly dataset: SyntheticDataset;
  readonly clientId: string;
  readonly clientSecret: string;
  close(): Promise<void>;
}

/**
 * Starts the mock on a free loopback port over the synthetic set. `tweak`
 * changes the set before the mock is built from it, to set up a case the seed
 * lacks; `pageSize` makes lists page sooner than the real 100.
 */
export async function startMock(
  o: {
    pageSize?: number;
    tweak?: (dataset: SyntheticDataset) => void;
    seedDate?: string;
  } = {},
): Promise<StartedMock> {
  const dataset = createSyntheticDataset({
    referenceDate: o.seedDate ?? AS_OF,
  });
  o.tweak?.(dataset);
  const server = createMockServer({
    store: new MockStore(dataset),
    clientId: MOCK_CLIENT_ID,
    clientSecret: MOCK_CLIENT_SECRET,
    ...(o.pageSize === undefined ? {} : { pageSize: o.pageSize }),
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${String(port)}`,
    dataset,
    clientId: MOCK_CLIENT_ID,
    clientSecret: MOCK_CLIENT_SECRET,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => {
          done();
        });
      }),
  };
}
