import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * A stub of OAuth 2.0 client credentials, shaped like Microsoft Entra's token
 * endpoint: enough for a connector to do what it would do against the real
 * one (ask for a token, send it as a bearer), and nothing more. The tokens are
 * random, kept in memory, and good for the run. The client id and secret are
 * made up and set in the environment; they protect nothing.
 */
export class TokenIssuer {
  private readonly tokens = new Set<string>();

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  isValid(token: string): boolean {
    return this.tokens.has(token);
  }

  private secretMatches(given: string): boolean {
    const digest = (text: string): Buffer =>
      createHash("sha256").update(text).digest();
    return timingSafeEqual(digest(given), digest(this.clientSecret));
  }

  /** The answer to a POST of the token form: an OAuth error or a bearer token. */
  issue(form: URLSearchParams): {
    status: number;
    body: Record<string, unknown>;
  } {
    const parsed = z
      .object({
        grant_type: z.string().min(1),
        client_id: z.string().min(1),
        client_secret: z.string().min(1),
      })
      .safeParse(Object.fromEntries(form));
    if (!parsed.success) {
      return {
        status: 400,
        body: {
          error: "invalid_request",
          error_description:
            "grant_type, client_id and client_secret are required.",
        },
      };
    }
    const {
      grant_type: grant,
      client_id: id,
      client_secret: secret,
    } = parsed.data;
    if (grant !== "client_credentials") {
      return {
        status: 400,
        body: {
          error: "unsupported_grant_type",
          error_description: "Only client_credentials is served.",
        },
      };
    }
    if (id !== this.clientId || !this.secretMatches(secret)) {
      return {
        status: 401,
        body: {
          error: "invalid_client",
          error_description: "The client id or secret is wrong.",
        },
      };
    }
    const token = `mock-token-${randomUUID()}`;
    this.tokens.add(token);
    return {
      status: 200,
      body: { token_type: "Bearer", expires_in: 3599, access_token: token },
    };
  }
}
