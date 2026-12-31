import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "../config/app-config.js";
import { S3ObjectStorage } from "./s3-object-storage.js";

// A store that takes a request and then says nothing: a stand-in on this
// machine, because MinIO cannot be told to do that.

const SILENCE_MS = 150;

describe("a store that goes silent", () => {
  let server: Server | null = null;
  let storage: S3ObjectStorage | null = null;

  afterEach(async () => {
    storage?.onApplicationShutdown();
    const closing = server;
    if (closing === null) return;
    closing.closeAllConnections();
    await new Promise((resolve) => closing.close(resolve));
  });

  async function storeThat(answers: RequestListener): Promise<S3ObjectStorage> {
    const listening = createServer(answers);
    server = listening;
    await new Promise<void>((resolve) => {
      listening.listen(0, "127.0.0.1", resolve);
    });
    const { port } = listening.address() as AddressInfo;
    storage = new S3ObjectStorage(
      {
        storage: {
          region: "ap-southeast-1",
          endpoint: `http://127.0.0.1:${String(port)}`,
          forcePathStyle: true,
          accessKeyId: "made-up",
          secretAccessKey: "made-up",
          bucket: "documents",
          createBucket: false,
        },
      } as unknown as AppConfig,
      SILENCE_MS,
    );
    return storage;
  }

  it("is asked twice and then given up, before it has answered anything", async () => {
    let asked = 0;
    const silent = await storeThat(() => {
      asked += 1;
    });
    await expect(silent.get("a.pdf")).rejects.toMatchObject({
      name: "TimeoutError",
    });
    expect(asked).toBe(2);
  });

  it("is given up in the middle of a file too", async () => {
    const halfway = await storeThat((_req, res) => {
      res.writeHead(200, { "Content-Length": "1000" });
      res.write("only the beginning");
    });
    await expect(halfway.get("a.pdf")).rejects.toMatchObject({
      name: "TimeoutError",
    });
  });

  it("is not one that is slow and still sends", async () => {
    const slow = await storeThat((_req, res) => {
      res.writeHead(200, { "Content-Length": "5" });
      let sent = 0;
      const next = () => {
        sent += 1;
        if (sent === 5) res.end("x");
        else {
          res.write("x");
          setTimeout(next, SILENCE_MS / 3);
        }
      };
      next();
    });
    const file = await slow.get("a.pdf");
    expect(file?.body.toString()).toBe("xxxxx");
  });
});
