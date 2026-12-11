import { createHash } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { DOCUMENT_HEADERS, HEADERS } from "@orderpilot/shared";
import request from "supertest";
import { PrismaService } from "../../src/database/prisma.service.js";
import { API, type Browser } from "./auth.js";
import { testConfig } from "./reset.js";
import type { TestApp } from "./test-app.js";

export const DOCUMENTS_PATH = `${API}/documents`;

/** A small PDF-shaped body. `extra` goes inside the file, so two values make two different files. */
export function makePdf(extra = ""): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n% ${extra}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    "latin1",
  );
}

/** The same bytes on every run, that look like compressed data. */
export function noise(length: number): Buffer {
  const out = Buffer.alloc(length);
  let block = createHash("sha256").update("documents").digest();
  for (let at = 0; at < length; at += block.length) {
    block.copy(out, at, 0, Math.min(block.length, length - at));
    block = createHash("sha256").update(block).digest();
  }
  return out;
}

export interface PostOptions {
  /** False sends no CSRF header; a string sends that value. Default: the browser's own. */
  readonly csrf?: boolean | string;
  /** Default application/pdf. */
  readonly contentType?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** A query string, such as `origin=synthetic`. */
  readonly query?: string;
  /** The display name, percent-encoded as the web does. */
  readonly fileName?: string;
  readonly attested?: boolean | string;
}

/** `POST /documents` as the page does it: a raw body, cookies and the CSRF header. */
export function postDocument(
  t: TestApp,
  browser: Browser | null,
  body: Buffer,
  options: PostOptions = {},
): request.Test {
  const path = DOCUMENTS_PATH;
  const req = request(t.app.getHttpServer()).post(
    options.query ? `${path}?${options.query}` : path,
  );
  if (browser) {
    const cookies = browser.cookieHeader(path);
    if (cookies) req.set("Cookie", cookies);
    if (options.csrf !== false) {
      req.set(
        HEADERS.csrf,
        typeof options.csrf === "string" ? options.csrf : browser.csrf,
      );
    }
  }
  req.set("Content-Type", options.contentType ?? "application/pdf");
  if (options.fileName !== undefined) {
    req.set(DOCUMENT_HEADERS.fileName, encodeURIComponent(options.fileName));
  }
  if (options.attested !== undefined) {
    req.set(DOCUMENT_HEADERS.syntheticAttested, String(options.attested));
  }
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    req.set(name, value);
  }
  return req.send(body);
}

/** `GET /documents/:id` as one browser, or with no session. */
export function getDocument(
  t: TestApp,
  browser: Browser | null,
  id: string,
): request.Test {
  const path = `${DOCUMENTS_PATH}/${id}`;
  const req = request(t.app.getHttpServer()).get(path);
  if (browser) req.set("Cookie", browser.cookieHeader(path));
  return req;
}

/**
 * A hand-written request, for the cases a client library will not send: a
 * Content-Length that is not the size of the body, and a body sent in chunks.
 * Resolves with the status line and body text, or null when the server closed
 * the connection without an answer.
 */
export async function rawPostDocument(
  t: TestApp,
  browser: Browser,
  options: {
    readonly declaredLength?: number;
    readonly body?: Buffer;
    /** Sent in chunks with no Content-Length, then the closing chunk. */
    readonly chunks?: Buffer[];
    /** Close the socket after the body, so the server sees a body shorter than the length declared. */
    readonly endAfterBody?: boolean;
  },
): Promise<{ status: number; text: string } | null> {
  const server: Server = t.app.getHttpServer();
  if (!server.listening) {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
  }
  const { port } = server.address() as AddressInfo;
  const head = [
    `POST ${DOCUMENTS_PATH} HTTP/1.1`,
    "Host: 127.0.0.1",
    `Cookie: ${browser.cookieHeader(DOCUMENTS_PATH)}`,
    `${HEADERS.csrf}: ${browser.csrf}`,
    "Content-Type: application/pdf",
    options.chunks
      ? "Transfer-Encoding: chunked"
      : `Content-Length: ${String(options.declaredLength ?? 0)}`,
    "Connection: close",
    "",
    "",
  ].join("\r\n");
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    let received = "";
    socket.on("data", (chunk: Buffer) => {
      received += chunk.toString("latin1");
    });
    const giveUp = setTimeout(() => {
      socket.destroy();
    }, 6000);
    socket.on("close", () => {
      clearTimeout(giveUp);
      const status = /^HTTP\/1\.1 (\d{3})/.exec(received);
      resolve(
        status
          ? {
              status: Number(status[1]),
              text: received.split("\r\n\r\n")[1] ?? "",
            }
          : null,
      );
    });
    socket.on("error", () => undefined);
    socket.write(head);
    if (options.chunks) {
      for (const chunk of options.chunks) {
        socket.write(`${chunk.length.toString(16)}\r\n`);
        socket.write(chunk);
        socket.write("\r\n");
      }
      socket.write("0\r\n\r\n");
    } else if (options.body) {
      socket.write(options.body);
    }
    if (options.endAfterBody) socket.end();
  });
}

export function prismaOf(t: TestApp): PrismaService["client"] {
  return t.app.get(PrismaService).client;
}

/** Every document row, oldest first. */
export function documentRows(t: TestApp) {
  return prismaOf(t).document.findMany({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

/** Every key in the test bucket: the way to prove a refused upload left nothing behind. */
export async function listObjectKeys(): Promise<string[]> {
  const { storage } = testConfig();
  const s3 = new S3Client({
    region: storage.region,
    ...(storage.endpoint === null ? {} : { endpoint: storage.endpoint }),
    forcePathStyle: storage.forcePathStyle,
    credentials: {
      accessKeyId: storage.accessKeyId,
      secretAccessKey: storage.secretAccessKey,
    },
  });
  try {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({
          Bucket: storage.bucket,
          ContinuationToken: token,
        }),
      );
      for (const object of page.Contents ?? []) {
        if (object.Key !== undefined) keys.push(object.Key);
      }
      token = page.NextContinuationToken;
    } while (token);
    return keys;
  } finally {
    s3.destroy();
  }
}

/**
 * `GET /documents/:id/file` as one browser, or with no session. The body is the
 * file's bytes when the answer is a PDF, and the parsed envelope otherwise
 * (or the bytes, when the answer is neither).
 */
export function getDocumentFile(
  t: TestApp,
  browser: Browser | null,
  id: string,
  headers: Readonly<Record<string, string>> = {},
): request.Test {
  const path = `${DOCUMENTS_PATH}/${id}/file`;
  const req = request(t.app.getHttpServer())
    .get(path)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        if (String(res.headers["content-type"]).startsWith("application/pdf")) {
          done(null, body);
          return;
        }
        // A file sent with the wrong type is not JSON: hand its bytes back, so
        // the test fails on the header it checks and does not hang in this parser.
        try {
          done(null, body.length > 0 ? JSON.parse(body.toString()) : {});
        } catch {
          done(null, body);
        }
      });
    });
  if (browser) req.set("Cookie", browser.cookieHeader(path));
  for (const [name, value] of Object.entries(headers)) req.set(name, value);
  return req;
}

/**
 * Every value a header was sent with, one entry for each header line. Node
 * joins repeated headers in `res.headers`, which would hide whether a policy
 * came as two lines or as one.
 */
export function rawHeaderValues(res: request.Response, name: string): string[] {
  const raw = (res as unknown as { res: { rawHeaders: string[] } }).res
    .rawHeaders;
  const values: string[] = [];
  for (let at = 0; at + 1 < raw.length; at += 2) {
    if (raw[at]?.toLowerCase() === name.toLowerCase()) {
      values.push(raw[at + 1] ?? "");
    }
  }
  return values;
}
