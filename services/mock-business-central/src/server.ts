import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { TokenIssuer } from "./auth.js";
import { ApiError, unauthorised } from "./errors.js";
import { handle, type Answer } from "./handlers.js";
import { DEFAULT_PAGE_SIZE } from "./odata.js";
import { MOCK_LABEL } from "./records-master.js";
import { resolveRoute } from "./routes.js";
import type { MockStore } from "./store.js";

const SERVICE = "mock-business-central";
const API_PREFIX = "/api/v2.0/";
const MAX_BODY_BYTES = 100 * 1024;
// A tenant segment is allowed in front, as Microsoft's own URL has one.
const TOKEN_PATH = /^(?:\/[A-Za-z0-9.-]{1,64})?\/oauth2\/v2\.0\/token$/u;
const SAFE_HOST = /^[A-Za-z0-9.:[\]-]{1,100}$/u;

export interface MockServerOptions {
  store: MockStore;
  clientId: string;
  clientSecret: string;
  /** The page size lists are cut at; API v2.0 pages at 100. */
  pageSize?: number;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new ApiError(
        413,
        "Request_EntityTooLarge",
        "The request body is too large.",
      );
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseJson(text: string): unknown {
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(
      400,
      "BadRequest",
      "Bad Request - the body is not valid JSON.",
    );
  }
}

function send(res: ServerResponse, answer: Answer): void {
  if (answer.status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  res.writeHead(answer.status, answer.headers);
  res.end(JSON.stringify(answer.body));
}

function fail(res: ServerResponse, error: unknown): void {
  if (error instanceof ApiError) {
    send(res, {
      status: error.status,
      body: { error: { code: error.code, message: error.message } },
      headers: error.allow === undefined ? {} : { Allow: error.allow },
    });
    return;
  }
  // An unexpected fault is a 500 with no detail: the mock never echoes its own internals.
  send(res, {
    status: 500,
    body: {
      error: { code: "InternalServerError", message: "The mock failed." },
    },
  });
}

/**
 * The mock Business Central. It keeps the template's contract (`GET /health`,
 * the `X-Mock-Service` header, the template's own envelope for a route that is
 * not Business Central's) and adds API v2.0 under `/api/v2.0` behind a stub of
 * OAuth client credentials. Every answer is labelled as a mock.
 */
export function createMockServer(options: MockServerOptions): Server {
  const issuer = new TokenIssuer(options.clientId, options.clientSecret);
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  return createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Mock-Service", SERVICE);
    res.setHeader("X-Mock-Label", MOCK_LABEL);
    void (async () => {
      try {
        const host = req.headers.host ?? "";
        const origin = `http://${SAFE_HOST.test(host) ? host : SERVICE}`;
        const url = new URL(req.url ?? "/", origin);
        const method = req.method ?? "GET";
        if (method === "GET" && url.pathname === "/health") {
          send(res, {
            status: 200,
            body: {
              status: "ok",
              service: SERVICE,
              mock: true,
              label: MOCK_LABEL,
            },
          });
        } else if (method === "POST" && TOKEN_PATH.test(url.pathname)) {
          const form = new URLSearchParams(await readBody(req));
          send(res, issuer.issue(form));
        } else if (url.pathname.startsWith(API_PREFIX)) {
          const bearer = /^Bearer (.+)$/u.exec(
            req.headers.authorization ?? "",
          )?.[1];
          if (!bearer || !issuer.isValid(bearer)) {
            throw unauthorised(
              "A bearer token from the token endpoint is required.",
            );
          }
          const route = resolveRoute(url.pathname.slice(API_PREFIX.length));
          const body =
            method === "POST" || method === "PATCH"
              ? parseJson(await readBody(req))
              : undefined;
          const ifMatch = req.headers["if-match"];
          send(
            res,
            handle(
              options.store,
              route,
              {
                method,
                path: `${url.pathname}${url.search}`,
                params: url.searchParams,
                origin,
                body,
                ifMatch: typeof ifMatch === "string" ? ifMatch : undefined,
              },
              pageSize,
            ),
          );
        } else {
          send(res, {
            status: 404,
            body: {
              error: {
                code: "NOT_FOUND",
                message: "This mock has no such route.",
                details: [],
                traceId: randomUUID(),
              },
            },
          });
        }
      } catch (error) {
        fail(res, error);
      }
    })();
  });
}
