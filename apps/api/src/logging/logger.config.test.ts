import { createServer, request as httpRequest } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "../config/app-config.js";
import { createRootLogger, requestLogging } from "./logger.config.js";

let server: Server | undefined;

afterEach(async () => {
  const closing = server;
  server = undefined;
  if (closing === undefined) return;
  closing.closeAllConnections();
  await new Promise((resolve) => closing.close(resolve));
});

/** One request through the real request logger, and what it wrote. */
async function logged(headers: Record<string, string>): Promise<string> {
  const chunks: string[] = [];
  const root = createRootLogger(AppConfig.fromEnv(baseEnv()), {
    write: (line: string) => {
      chunks.push(line);
    },
  });
  const [http] = requestLogging(root);
  const created = createServer((req, res) => {
    http?.(req as never, res as never, () => {
      res.statusCode = 202;
      res.end();
    });
  });
  server = created;
  await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
  const { port } = created.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    const req = httpRequest(
      { port, host: "127.0.0.1", method: "POST", path: "/documents", headers },
      (res) => {
        res.resume();
        res.on("end", resolve);
      },
    );
    req.on("error", reject);
    req.end();
  });
  // The line is written when the response finishes, a moment after the client sees the end.
  await new Promise((resolve) => setTimeout(resolve, 20));
  return chunks.join("");
}

describe("the request log", () => {
  it("never writes the name of an uploaded file, which is the person's own", async () => {
    const raw = await logged({
      "X-File-Name": "Acme%20PO%201234%20secret.pdf",
    });
    expect(raw).toContain('"x-file-name":"[redacted]"');
    expect(raw).not.toContain("Acme");
    expect(raw).not.toContain("secret");
  });
});
