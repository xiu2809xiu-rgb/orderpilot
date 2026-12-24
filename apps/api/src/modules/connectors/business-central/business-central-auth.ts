import { z } from "zod";
import type {
  ConnectorRuntime,
  OperationBudget,
} from "../http/connector-runtime.js";
import type { JsonHttpClient } from "../http/json-client.js";
import type { BusinessCentralSettings } from "./business-central-settings.js";

/** How long before its stated expiry a token is replaced, so no call carries one that dies in flight. */
const EARLY_MS = 60_000;

/**
 * What the token endpoint answers. `expires_in` is a number from Entra's v2
 * endpoint and a string from some versions, so both are read. The token is
 * held as text and never leaves this class except in a header.
 */
const tokenAnswerSchema = z.object({
  token_type: z.string().refine((type) => type.toLowerCase() === "bearer"),
  expires_in: z
    .union([z.number(), z.string().refine((text) => /^\d{1,6}$/.test(text))])
    .transform(Number)
    .pipe(z.number().int().min(1).max(86_400)),
  access_token: z.string().min(1).max(8192),
});

interface Cached {
  readonly token: string;
  readonly validUntil: number;
}

export type AuthHeaders = Readonly<Record<string, string>>;

/**
 * OAuth 2.0 client credentials for Business Central. One token is kept until
 * a minute before it expires, and callers that ask while a request is in
 * flight share it (single flight), so a burst of reads signs in once. The
 * secret is revealed in one place: the form.
 */
export class TokenProvider {
  private cached: Cached | null = null;
  private inflight: Promise<string> | null = null;

  constructor(
    private readonly settings: BusinessCentralSettings,
    private readonly client: JsonHttpClient,
    private readonly runtime: ConnectorRuntime,
  ) {}

  /** True while a token is held that has not reached its replacement time. */
  hasValidToken(): boolean {
    return (
      this.cached !== null &&
      this.runtime.clock.now().getTime() < this.cached.validUntil
    );
  }

  invalidate(): void {
    this.cached = null;
  }

  async token(budget: OperationBudget): Promise<string> {
    if (this.cached !== null && this.hasValidToken()) return this.cached.token;
    this.inflight ??= this.request(budget).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** The header every API call carries. */
  async headers(budget: OperationBudget): Promise<AuthHeaders> {
    return { Authorization: `Bearer ${await this.token(budget)}` };
  }

  /** After a 401: drop the token and sign in once more. */
  async renew(budget: OperationBudget): Promise<AuthHeaders> {
    this.invalidate();
    return this.headers(budget);
  }

  private async request(budget: OperationBudget): Promise<string> {
    const form = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.settings.clientId,
      client_secret: this.settings.clientSecret.reveal(),
      scope: this.settings.scope,
    });
    const answer = await this.client.postForm(this.settings.tokenUrl, form, {
      schema: tokenAnswerSchema,
      budget,
    });
    const statedMs = answer.expires_in * 1000;
    // A token that lives a minute or less is replaced at half its life, not at once.
    const lifetimeMs =
      statedMs <= EARLY_MS ? statedMs / 2 : statedMs - EARLY_MS;
    this.cached = {
      token: answer.access_token,
      validUntil: this.runtime.clock.now().getTime() + lifetimeMs,
    };
    return answer.access_token;
  }
}
