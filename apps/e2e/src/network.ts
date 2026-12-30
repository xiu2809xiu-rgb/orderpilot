import { createServer, request } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import type { BrowserContext } from "@playwright/test";
import { test } from "./fixtures.js";

export interface Network {
  /** Where the browser sends its requests. */
  readonly address: string;
  /** Ends every connection, also one that is in use, and lets no new one begin. */
  cut: (browser: BrowserContext) => Promise<void>;
  mend: (browser: BrowserContext) => Promise<void>;
}

/** A small proxy on this machine, which passes on what it is given. */
async function openNetwork(): Promise<Network & { close: () => void }> {
  const connections = new Set<Socket>();
  const proxy = createServer((asked, answer) => {
    const { url = "", method, headers } = asked;
    const onward = request(url, { method, headers }, (given) => {
      answer.writeHead(given.statusCode ?? 502, given.rawHeaders);
      // A stream has its first word later than its headers.
      answer.flushHeaders();
      given.pipe(answer);
    });
    onward.on("error", () => answer.destroy());
    answer.on("close", () => onward.destroy());
    asked.pipe(onward);
  });
  // What a test asks for itself, with `route.fetch()`, comes through a tunnel, also over plain HTTP.
  proxy.on("connect", (asked, near, head) => {
    const [host, port] = (asked.url ?? "").split(":");
    const far = connect(Number(port), host, () => {
      near.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      far.write(head);
      near.pipe(far).pipe(near);
    });
    far.on("error", () => near.destroy());
    near.on("error", () => far.destroy());
    near.on("close", () => far.destroy());
  });
  proxy.on("connection", (connection) => {
    connections.add(connection);
    connection.on("close", () => connections.delete(connection));
  });
  const hangUp = () => {
    for (const connection of connections) connection.destroy();
  };
  await new Promise<void>((resolve) => {
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const { port } = proxy.address() as AddressInfo;
  return {
    address: `http://127.0.0.1:${String(port)}`,
    cut: async (browser) => {
      await browser.setOffline(true);
      hangUp();
    },
    mend: (browser) => browser.setOffline(false),
    close: () => {
      proxy.close();
      hangUp();
    },
  };
}

/**
 * `test` with a network that can be cut. Playwright's own `setOffline` refuses
 * what the page asks for from then on, but a request that is open already stays
 * open: a stream would go on as if nothing had happened. So everything the
 * page asks for goes through a proxy, which hangs up as well.
 *
 * Only the page's own context gets the proxy. The option `proxy` would also
 * send the test's own calls through it, and a colleague is on another network.
 */
export const testWithNetwork = test.extend<{ network: Network }>({
  // Playwright wants a pattern here, also when nothing is taken from it.
  // eslint-disable-next-line no-empty-pattern
  network: async ({}, use) => {
    const network = await openNetwork();
    await use(network);
    network.close();
  },
  context: async ({ browser, network }, use) => {
    const context = await browser.newContext({
      proxy: { server: network.address },
    });
    await use(context);
    await context.close();
  },
});
