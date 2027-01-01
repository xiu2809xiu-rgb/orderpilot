import {
  AI_PROVIDER_SETTINGS,
  DATA_ORIGINS,
  documentTypeSchema,
} from "@orderpilot/shared";
import { z } from "zod";
import { isMailpitHost } from "../modules/mail/domain/mail-destination.js";
import {
  isEnvironmentName,
  isTenantId,
  needsEnvironment,
  needsTenant,
} from "./master-data-settings.js";
import { parseSender } from "./mail-settings.js";
import { isLoopbackHost, isPlainHttpUrl } from "./url-rules.js";

/** Where the API runs. Separate from NODE_ENV: a demo stack runs in production mode. */
export const APP_ENVS = ["local", "demo", "production"] as const;

const booleanFlag = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

/** Comma-separated origins, such as `http://localhost:5173,https://demo.example.com`. */
const originList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(
    z.array(
      z.string().refine(isOrigin, {
        error: "Each origin must look like https://host[:port], with no path",
      }),
    ),
  );

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === value
    );
  } catch {
    return false;
  }
}

/**
 * An empty or blank value counts as unset. Compose passes a bare name through
 * as an empty string, and a person who blanks a line in .env means "off".
 */
function unsetWhenEmpty(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const optionalText = z.preprocess(
  unsetWhenEmpty,
  z.string().trim().min(1).optional(),
);

/** A key for a model provider. Long enough to be real is not checked: providers differ. */
const optionalSecret = z.preprocess(
  unsetWhenEmpty,
  z.string().trim().min(1).max(4096).optional(),
);

/**
 * A true or false that an empty value leaves unset. Compose passes a bare name
 * through as an empty string, which must read as the default, not as an error.
 */
const booleanFlagWhenSet = z.preprocess(
  unsetWhenEmpty,
  z.enum(["true", "false"]).default("false"),
);

/**
 * Kinds of paper: "CUSTOMER_PO,AWB/BILL_OF_LADING". A comma stands between two
 * that are both asked for, and a slash between two of which one is enough.
 */
const paperList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((entry) => entry.split("/").map((kind) => kind.trim())),
  )
  .pipe(z.array(z.array(documentTypeSchema)));

function boundedInt(min: number, max: number, fallback: number) {
  return z.preprocess(
    unsetWhenEmpty,
    z.coerce.number().int().min(min).max(max).default(fallback),
  );
}

/** A price in USD per million tokens, as a decimal string so no float is involved. */
const priceText = z.preprocess(
  unsetWhenEmpty,
  z
    .string()
    .trim()
    .regex(/^\d{1,6}(\.\d{1,6})?$/, "Must be a plain decimal such as 0.15")
    .default("0"),
);

/** A dollar limit with up to two decimals: "5.00". A blank value falls back to the default. */
const dailyCostLimitText = z.preprocess(
  unsetWhenEmpty,
  z
    .string()
    .trim()
    .regex(
      /^\d{1,6}(\.\d{1,2})?$/,
      "Must be dollars with up to two decimals, such as 5.00",
    )
    .default("5.00"),
);

const optionalPriceText = z.preprocess(
  unsetWhenEmpty,
  z
    .string()
    .trim()
    .regex(/^\d{1,6}(\.\d{1,6})?$/, "Must be a plain decimal such as 3")
    .optional(),
);

/** Where an OpenAI-compatible provider is reached: http or https, and no key in the URL. */
const baseUrlText = z.preprocess(
  unsetWhenEmpty,
  z
    .string()
    .trim()
    .refine(isPlainHttpUrl, {
      error:
        "Must be an http or https URL such as https://host/v1, with no user name or password in it",
    })
    .optional(),
);

/** An address that may hold the placeholders {tenant} and {environment}, and no password. */
const plainUrlText = z.preprocess(
  unsetWhenEmpty,
  z
    .string()
    .trim()
    .refine(isPlainHttpUrl, {
      error: "Must be an http or https URL with no user name or password in it",
    })
    .optional(),
);

export const MASTER_DATA_SOURCES = ["synthetic", "business-central"] as const;

/** The values of AI_PROVIDER: the shared tuple is the one source. */
export const AI_PROVIDER_NAMES = AI_PROVIDER_SETTINGS;

/** How a provider is asked for JSON. zod validates the answer whichever is used. */
export const AI_STRUCTURED_OUTPUTS = [
  "json_schema",
  "json_object",
  "prompt",
] as const;

/** How hard Claude thinks (output_config.effort). Only the anthropic provider reads it. */
export const AI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

/**
 * The JWT secret the API falls back to outside production, and the value
 * `.env.example` ships. It is public, so production refuses it.
 */
export const DEFAULT_JWT_SECRET =
  "local-development-secret-not-for-production-use";

/** The bank fingerprint key `.env.example` ships. It is public, so only a laptop may use it. */
export const LOCAL_BANK_FINGERPRINT_KEY =
  "local-development-bank-fingerprint-key-not-for-production-use";

/**
 * Every environment variable the API reads, with its safe default. A variable
 * with no default is required: the API refuses to start without it.
 *
 * Later stories add their own variables here and to the root `.env.example`.
 */
export const envSchema = z
  .object({
    // Required on purpose. A missing value must never fall back to `local`,
    // which has the loosest safety rules.
    APP_ENV: z.enum(APP_ENVS),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DEMO_MODE: booleanFlag.default(false),
    // The proposal demo's storyline order (PO 4471-26) in the generated data.
    DEMO_STORYLINE: booleanFlag.default(false),

    API_HOST: z.string().min(1).default("127.0.0.1"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    // How many reverse proxies sit in front of the API. Rate limiting and
    // logs read the client address through this many hops, never further.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),

    CORS_ORIGINS: originList.default(["http://localhost:5173"]),

    RATE_LIMIT_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(60),
    // Counted for each route and client address. One address is often a whole
    // office, and each of its open pages asks again for what it shows when a
    // colleague changes that (ADR 0111).
    RATE_LIMIT_MAX_REQUESTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(100_000)
      .default(1200),

    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),

    // Off in production unless asked for. Decided after parsing.
    SWAGGER_ENABLED: booleanFlag.optional(),

    // PostgreSQL. Required: there is no default that would be right on every
    // machine, because the port comes from the root .env.
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\/\S+$/, "Must start with postgresql://"),

    // Whether the API works through the queues as well (P-15, ADR 0111). The
    // worker always does. Two at once do no harm: a job goes to one of them.
    API_RUNS_JOBS: booleanFlag.default(true),

    // How often the workflow sweep sends what has come due. 0 switches it off.
    WORKFLOW_SWEEP_SECONDS: z.coerce.number().int().min(0).default(60),

    // How many documents one person (in a demo, one sign-in) may upload in a
    // rolling hour and a rolling day. A duplicate and a refused file are not
    // counted. Beyond either the upload is refused with RATE_LIMITED.
    DOCUMENT_UPLOADS_PER_HOUR: boundedInt(1, 10_000, 10),
    DOCUMENT_UPLOADS_PER_DAY: boundedInt(1, 100_000, 50),

    // How long an upload that is not confirmed is kept, in days from the moment
    // it was stored (ADR 0090), and how long one nobody stated to be synthetic
    // is kept. A confirmed document is never removed by this rule. 0 switches
    // the rule off.
    DOCUMENT_RETENTION_DAYS: boundedInt(0, 3_650, 30),
    DOCUMENT_REAL_RETENTION_DAYS: boundedInt(0, 3_650, 7),

    // The largest body the upload takes for each kind of file, in MiB (ADR
    // 0082). A bigger body is refused with 413 before it is read to the end.
    DOCUMENT_MAX_PDF_MB: boundedInt(1, 100, 10),
    DOCUMENT_MAX_IMAGE_MB: boundedInt(1, 100, 8),
    DOCUMENT_MAX_XLSX_MB: boundedInt(1, 100, 5),
    DOCUMENT_MAX_CSV_MB: boundedInt(1, 100, 2),

    // Reading a stored PDF (P-18, step 2, ADR 0076). The job parses in a child
    // process, which it kills at the deadline. A file over a cap is refused,
    // never cut.
    DOCUMENT_READ_ENABLED: booleanFlag.default(true),
    DOCUMENT_READ_MAX_PAGES: boundedInt(1, 200, 20),
    DOCUMENT_READ_MAX_CHARS: boundedInt(1_000, 5_000_000, 200_000),
    DOCUMENT_READ_MAX_ITEMS_PER_PAGE: boundedInt(10, 100_000, 5_000),
    // A spreadsheet or CSV is read by the same rules: its sheets count as
    // pages, and these two cap the rows of a sheet and the cells of all.
    DOCUMENT_READ_MAX_ROWS: boundedInt(10, 1_000_000, 10_000),
    DOCUMENT_READ_MAX_CELLS: boundedInt(100, 5_000_000, 100_000),
    // The most one compressed stream, and all of them together, may unpack to.
    DOCUMENT_READ_MAX_STREAM_MB: boundedInt(1, 1_024, 64),
    DOCUMENT_READ_MAX_UNPACKED_MB: boundedInt(1, 4_096, 256),
    DOCUMENT_READ_TIMEOUT_SECONDS: boundedInt(1, 300, 20),
    // The child process's V8 heap limit. Memory outside the heap is bounded by
    // the unpacked caps and the deadline.
    DOCUMENT_READ_HEAP_MB: boundedInt(64, 4_096, 256),

    // Delivering the domain events in the outbox (P-15, ADR 0111). Off, they
    // are still stored, and wait there.
    EVENT_DELIVERY_ENABLED: booleanFlag.default(true),

    // Pictures read by a vision model (ADR 0085). A picture or a scan over a
    // cap ends with its own reason, and is never cut. The long edge is also
    // held to the limit of the model's tier.
    DOCUMENT_VISION_MAX_PAGES: boundedInt(1, 20, 6),
    DOCUMENT_VISION_LONG_EDGE: boundedInt(784, 2_576, 1_568),
    DOCUMENT_VISION_MAX_MEGAPIXELS: boundedInt(1, 50, 24),
    DOCUMENT_VISION_MAX_IMAGE_KB: boundedInt(100, 20_000, 3_000),
    DOCUMENT_VISION_RENDER_SECONDS: boundedInt(1, 300, 30),
    DOCUMENT_VISION_HEAP_MB: boundedInt(128, 4_096, 512),
    DOCUMENT_VISION_BUDGET_SECONDS: boundedInt(30, 3_600, 600),
    DOCUMENT_VISION_CONCURRENCY: boundedInt(1, 4, 1),

    // Redis, with the database number at the end (redis://host:6379/0).
    REDIS_URL: z
      .string()
      .regex(/^rediss?:\/\/\S+$/, "Must start with redis://"),

    // Document storage over the S3 API. Leave S3_ENDPOINT out for AWS S3.
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_BUCKET: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
        "Must be a valid bucket name: 3 to 63 lower-case letters, digits, dots or hyphens",
      ),
    // MinIO needs path-style addressing. Decided after parsing: on when an
    // endpoint is set, unless said otherwise.
    S3_FORCE_PATH_STYLE: booleanFlag.optional(),
    S3_CREATE_BUCKET: booleanFlag.default(false),

    // Sessions (P-10). The secret signs the access token (HS256). Production
    // refuses the default and anything shorter than 32 characters.
    JWT_SECRET: z.string().min(32).default(DEFAULT_JWT_SECRET),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(900),
    REFRESH_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(2_592_000)
      .default(604_800),
    // Secure cookies. Only APP_ENV=local may turn it off, for plain http on
    // a laptop. Decided after parsing.
    COOKIE_SECURE: booleanFlag.default(true),
    // Sign-in attempts per client in each rate-limit window: stricter than
    // the rest of the API.
    AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(100_000)
      .default(20),
    // The password of every seeded account, for local and demo use only.
    // Without it the seeded accounts have no password.
    DEMO_PASSWORD: z.string().min(8).max(128).optional(),

    // Set by the image build (P-13). Shown by /health.
    GIT_SHA: z.string().min(1).optional(),

    // Monitoring (G-1). Each is off unless set (ADRs 0021, 0022 and 0028).
    // Traces and metrics go over OTLP/HTTP to this collector, such as http://127.0.0.1:4318.
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    // /metrics answers only to this bearer token, and not at all without one.
    METRICS_TOKEN: z.string().min(24).optional(),
    // Errors go to Sentry only when this is set.
    SENTRY_DSN: z.url().optional(),

    // Keys the fingerprints of vendors' bank details (F-5), so a stolen table
    // cannot be reversed by guessing account numbers. Separate from the JWT
    // secret: rotating that must not make every vendor look changed. Without
    // it a comparison fails closed.
    BANK_FINGERPRINT_KEY: z.string().min(32).optional(),

    // Temporary (ADR 0056): "on" lets any one of the approver group decide an
    // approval (#252). "off" keeps today's chain, its substitutes and its limits
    // exactly as they were, until area 2 routes with the group (#251) and turns
    // it on. A follow-up removes the switch and the old chain.
    APPROVER_GROUP: z.enum(["off", "on"]).default("off"),
    // The approver group's approval limits are switchable, with none set,
    // until Spectra confirms them (ADR 0049, ADR 0056). They count only while
    // APPROVER_GROUP is on: the old chain always applies its limits. Only "on"
    // turns them on; any other value is refused, so a typo cannot switch them.
    APPROVAL_LIMITS: z.enum(["off", "on"]).default("off"),
    // Spectra has no approval on the sales side today (A-19, #251 point 9), so
    // a sales order waits for no approver before its PI goes out. "on" makes it
    // wait for one; any other value is refused.
    SALES_APPROVAL: z.enum(["off", "on"]).default("off"),
    // How many months of sales an SPR's suggested quantity aims for. Spectra
    // gave the basis, stock and the run rate, and no target (A-17), so without
    // this nothing is suggested. The upper bound only catches a typing slip.
    SPR_TARGET_COVER_MONTHS: z.preprocess(
      unsetWhenEmpty,
      z.coerce.number().int().min(1).max(24).optional(),
    ),
    // What Spectra's auditors ask for with each invoice (A-57). An audit pack's
    // index says which of these an invoiced order has not.
    AUDIT_PACK_PAPERS: z.preprocess(
      unsetWhenEmpty,
      paperList.prefault(
        "CUSTOMER_PO,PROFORMA_INVOICE,SALES_INVOICE,PACKING_LIST,AWB/BILL_OF_LADING,PAYMENT_ADVICE",
      ),
    ),
    // The AI gateway (P-17). The default is the offline mock: no key, no
    // network. Only synthetic data may be sent to any other provider, and a
    // free-tier provider may keep and use what it is sent.
    AI_PROVIDER: z.preprocess(
      unsetWhenEmpty,
      z.enum(AI_PROVIDER_NAMES).default("mock"),
    ),
    GEMINI_API_KEY: optionalSecret,
    GROQ_API_KEY: optionalSecret,
    ANTHROPIC_API_KEY: optionalSecret,
    // For openai-compatible only: OpenRouter, NVIDIA NIM, Ollama and the like.
    // The gemini and groq presets know their own addresses.
    AI_BASE_URL: baseUrlText,
    AI_API_KEY: optionalSecret,
    // No model id has a default: ids change faster than releases do.
    AI_MODEL: optionalText,
    AI_VISION_MODEL: optionalText,
    AI_STRUCTURED_OUTPUT: z.preprocess(
      unsetWhenEmpty,
      z.enum(AI_STRUCTURED_OUTPUTS).default("json_schema"),
    ),
    // Claude only: how much it thinks before answering. More costs more.
    AI_EFFORT: z.preprocess(
      unsetWhenEmpty,
      z.enum(AI_EFFORTS).default("medium"),
    ),
    AI_TIMEOUT_MS: boundedInt(1000, 300_000, 60_000),
    AI_MAX_ATTEMPTS: boundedInt(1, 5, 3),
    AI_MAX_TOOL_STEPS: boundedInt(1, 10, 5),
    AI_MAX_IMAGES_PER_REQUEST: boundedInt(1, 10, 3),
    AI_MAX_OUTPUT_TOKENS: boundedInt(1, 131_072, 8192),
    // The daily ceiling on a real provider, per Singapore day (ADR 0089). 0
    // blocks every real call; there is no unlimited value. The mock is never limited.
    AI_DAILY_CALL_LIMIT: boundedInt(0, 100_000, 200),
    AI_DAILY_COST_LIMIT_USD: dailyCostLimitText,
    // Prices drift, so they are configuration and the cost is an estimate.
    AI_PRICE_INPUT_USD_PER_MTOK: priceText,
    AI_PRICE_OUTPUT_USD_PER_MTOK: priceText,
    // The prices of a call that carries page images, when the vision model is
    // not the text model. Both or neither: with neither, such a call is costed
    // at the prices above (ADR 0085).
    AI_VISION_PRICE_INPUT_USD_PER_MTOK: optionalPriceText,
    AI_VISION_PRICE_OUTPUT_USD_PER_MTOK: optionalPriceText,
    // Bedrock reads no ambient credentials: AppConfig is the only reader of
    // the environment.
    AI_BEDROCK_REGION: optionalText,
    AI_BEDROCK_ACCESS_KEY_ID: optionalSecret,
    AI_BEDROCK_SECRET_ACCESS_KEY: optionalSecret,
    AI_BEDROCK_SESSION_TOKEN: optionalSecret,

    // What the stored data is (P-95). Spark tells the destination check from
    // this, so it is the one switch between "synthetic" and a deployment that
    // holds a real customer's data. Unset or blank is left undefined here, and
    // AppConfig reads it as synthetic anywhere but production, where the rule
    // below requires it. Any other word than the two is refused at start-up,
    // and only Spark itself treats a value it cannot read as real.
    DATA_ORIGIN: z.preprocess(unsetWhenEmpty, z.enum(DATA_ORIGINS).optional()),
    // Spark's cost limits: questions a person may ask in a minute, and in a day.
    SPARK_QUESTIONS_PER_MINUTE: boundedInt(1, 10_000, 6),
    SPARK_QUESTIONS_PER_DAY: boundedInt(1, 100_000, 100),

    // Where items, customers, vendors, vendor bank accounts and stock come
    // from (P-20). Sales orders, purchase orders, SPRs and agreed prices stay
    // on the synthetic source in both, and production refuses the second.
    MASTER_DATA_SOURCE: z.preprocess(
      unsetWhenEmpty,
      z.enum(MASTER_DATA_SOURCES).default("synthetic"),
    ),
    BC_API_URL: plainUrlText,
    BC_TOKEN_URL: plainUrlText,
    BC_TENANT_ID: optionalText,
    BC_ENVIRONMENT: optionalText,
    BC_COMPANY: optionalText,
    BC_CLIENT_ID: optionalText,
    BC_CLIENT_SECRET: optionalSecret,
    BC_SCOPE: z.preprocess(
      unsetWhenEmpty,
      z
        .string()
        .trim()
        .min(1)
        .max(512)
        .default("https://api.businesscentral.dynamics.com/.default"),
    ),
    BC_TIMEOUT_MS: boundedInt(500, 60_000, 10_000),
    BC_MAX_ATTEMPTS: boundedInt(1, 6, 3),
    // The whole read: every page and every retry. The API's own request
    // timeout should be longer than this.
    BC_OPERATION_DEADLINE_MS: boundedInt(1_000, 120_000, 20_000),
    BC_MAX_ROWS: boundedInt(1_000, 200_000, 50_000),
    // Cards only: stock and bank accounts are never kept. 0 turns the cache off.
    BC_CACHE_SECONDS: boundedInt(0, 300, 30),
    BC_IS_MOCK: booleanFlagWhenSet.transform((value) => value === "true"),
    // How long a second person's approval of a connector write waits to be
    // used (P-20 step 3b). After it a new preview is needed.
    CONNECTOR_WRITE_APPROVAL_MINUTES: boundedInt(5, 1440, 60),

    // Outgoing mail (P-87 step 2, ADR 0104). It goes to Mailpit and nowhere
    // else: the host must be one of four names, in every environment, checked
    // below so that one message names the variable. Unset, the host is
    // 127.0.0.1 outside production, and in production nothing is sent.
    SMTP_HOST: z.preprocess(
      unsetWhenEmpty,
      z.string().trim().toLowerCase().min(1).max(253).optional(),
    ),
    SMTP_PORT: boundedInt(1, 65_535, 1_025),
    SMTP_FROM: z.preprocess(
      unsetWhenEmpty,
      z
        .string()
        .trim()
        .min(1)
        .max(400)
        .default("OrderPilot <orderpilot@example.test>"),
    ),
    // The one deadline of one send. A send holds a row lock for this long at most.
    SMTP_TIMEOUT_MS: boundedInt(500, 15_000, 5_000),
  })
  .superRefine((env, ctx) => {
    if (env.APP_ENV !== "local" && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: "custom",
        path: ["COOKIE_SECURE"],
        message: "Cookies must be Secure unless APP_ENV is local",
      });
    }
    // The default is public, and anyone who can sign a token can be anyone.
    // A demo stack is reachable by others, so only a laptop may use it.
    if (env.APP_ENV !== "local" && env.JWT_SECRET === DEFAULT_JWT_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message:
          "Set your own JWT secret unless APP_ENV is local: the default is public",
      });
    }
    if (
      env.APP_ENV !== "local" &&
      env.BANK_FINGERPRINT_KEY === LOCAL_BANK_FINGERPRINT_KEY
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["BANK_FINGERPRINT_KEY"],
        message:
          "Set your own bank fingerprint key unless APP_ENV is local: this one is public",
      });
    }
    requireAiSettings(env, ctx);
    requireBusinessCentralSettings(env, ctx);
    requireMailSettings(env, ctx);
    if (
      (env.AI_VISION_PRICE_INPUT_USD_PER_MTOK === undefined) !==
      (env.AI_VISION_PRICE_OUTPUT_USD_PER_MTOK === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["AI_VISION_PRICE_OUTPUT_USD_PER_MTOK"],
        message:
          "Set both vision prices or neither: one alone would cost half of every call at the wrong price",
      });
    }
    if (env.APP_ENV !== "production") return;
    if (env.DEMO_PASSWORD !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["DEMO_PASSWORD"],
        message: "Demo passwords are for local and demo use, not production",
      });
    }
    if (env.DEMO_MODE) {
      ctx.addIssue({
        code: "custom",
        path: ["DEMO_MODE"],
        message: "Demo mode must be false when APP_ENV is production",
      });
    }
    // An unset line reads as synthetic everywhere else, so a deployment that
    // holds real data and forgot it would tell the policy its data is synthetic.
    if (env.DATA_ORIGIN === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["DATA_ORIGIN"],
        message:
          "Set DATA_ORIGIN to synthetic or real when APP_ENV is production",
      });
    }
    if (env.CORS_ORIGINS.some((origin) => origin.startsWith("http://"))) {
      ctx.addIssue({
        code: "custom",
        path: ["CORS_ORIGINS"],
        message: "Production origins must use https",
      });
    }
  });

export type Env = z.output<typeof envSchema>;

/**
 * Business Central needs its address, company and credentials. Each message
 * names the variable and never a value: a secret may be what is wrong.
 */
function requireBusinessCentralSettings(
  env: Env,
  ctx: z.core.$RefinementCtx,
): void {
  const add = (name: string, message: string): void => {
    ctx.addIssue({ code: "custom", path: [name], message });
  };
  if (env.BC_TENANT_ID !== undefined && !isTenantId(env.BC_TENANT_ID)) {
    add(
      "BC_TENANT_ID",
      "Must be 1 to 64 letters, digits, dots, underscores or hyphens",
    );
  }
  if (
    env.BC_ENVIRONMENT !== undefined &&
    !isEnvironmentName(env.BC_ENVIRONMENT)
  ) {
    add(
      "BC_ENVIRONMENT",
      "Must be 1 to 64 letters, digits, underscores or hyphens",
    );
  }
  if (env.MASTER_DATA_SOURCE !== "business-central") return;
  if (env.APP_ENV === "production") {
    add(
      "MASTER_DATA_SOURCE",
      "Production cannot use business-central yet: sales orders, purchase orders, SPRs and agreed prices would still be synthetic beside real records",
    );
  }
  const need = (name: keyof Env): void => {
    if (env[name] === undefined) {
      add(
        name,
        "Set it in the root .env file: MASTER_DATA_SOURCE is business-central",
      );
    }
  };
  need("BC_API_URL");
  need("BC_TOKEN_URL");
  need("BC_COMPANY");
  need("BC_CLIENT_ID");
  need("BC_CLIENT_SECRET");
  const urls = [env.BC_API_URL, env.BC_TOKEN_URL];
  if (urls.some(needsTenant) && env.BC_TENANT_ID === undefined) {
    add(
      "BC_TENANT_ID",
      "Set it in the root .env file: an address holds {tenant}",
    );
  }
  if (urls.some(needsEnvironment) && env.BC_ENVIRONMENT === undefined) {
    add(
      "BC_ENVIRONMENT",
      "Set it in the root .env file: an address holds {environment}",
    );
  }
  // Credentials over plain http are for this machine and for the compose mock only.
  for (const [name, value] of [
    ["BC_API_URL", env.BC_API_URL],
    ["BC_TOKEN_URL", env.BC_TOKEN_URL],
  ] as const) {
    if (value === undefined || !isPlainHttpUrl(value)) continue;
    const url = new URL(value);
    if (
      url.protocol === "http:" &&
      !env.BC_IS_MOCK &&
      !isLoopbackHost(url.hostname)
    ) {
      add(
        name,
        "Must be https, unless it runs on this machine or BC_IS_MOCK is true",
      );
    }
  }
}

/**
 * Mail goes to Mailpit only. Each message names the variable and never its
 * value: a host or a sender pasted by mistake may be a secret.
 */
function requireMailSettings(env: Env, ctx: z.core.$RefinementCtx): void {
  if (env.SMTP_HOST !== undefined && !isMailpitHost(env.SMTP_HOST)) {
    ctx.addIssue({
      code: "custom",
      path: ["SMTP_HOST"],
      message:
        "Must be mailpit, localhost, 127.0.0.1 or ::1: mail goes to Mailpit only (ADR 0104)",
    });
  }
  if (parseSender(env.SMTP_FROM) === null) {
    ctx.addIssue({
      code: "custom",
      path: ["SMTP_FROM"],
      message:
        "Must be an address on a reserved test domain, bare or as Name <address>, with a plain name of at most 64 characters (ADR 0104)",
    });
  }
}

/**
 * A chosen provider needs its own settings. Each message names the variable
 * and the file to put it in, and never a value: a key may be what is wrong.
 */
function requireAiSettings(env: Env, ctx: z.core.$RefinementCtx): void {
  const need = (name: keyof typeof env, why: string): void => {
    if (env[name] !== undefined) return;
    ctx.addIssue({
      code: "custom",
      path: [name],
      message: `Set it in the root .env file: ${why}`,
    });
  };
  switch (env.AI_PROVIDER) {
    case "mock":
      return;
    case "gemini":
      need("GEMINI_API_KEY", "AI_PROVIDER is gemini");
      need("AI_MODEL", "AI_PROVIDER is gemini and no model id is assumed");
      return;
    case "groq":
      need("GROQ_API_KEY", "AI_PROVIDER is groq");
      need("AI_MODEL", "AI_PROVIDER is groq and no model id is assumed");
      return;
    case "anthropic":
      need("ANTHROPIC_API_KEY", "AI_PROVIDER is anthropic");
      need("AI_MODEL", "AI_PROVIDER is anthropic and no model id is assumed");
      return;
    case "openai-compatible":
      need("AI_BASE_URL", "AI_PROVIDER is openai-compatible");
      need(
        "AI_MODEL",
        "AI_PROVIDER is openai-compatible and no model id is assumed",
      );
      if (env.APP_ENV === "production" && env.AI_BASE_URL !== undefined) {
        const url = new URL(env.AI_BASE_URL);
        if (url.protocol !== "https:" && !isLoopbackHost(url.hostname)) {
          ctx.addIssue({
            code: "custom",
            path: ["AI_BASE_URL"],
            message:
              "Production must reach the provider over https, unless it runs on this machine",
          });
        }
      }
      return;
    case "bedrock":
      need("AI_BEDROCK_REGION", "AI_PROVIDER is bedrock");
      need("AI_BEDROCK_ACCESS_KEY_ID", "AI_PROVIDER is bedrock");
      need("AI_BEDROCK_SECRET_ACCESS_KEY", "AI_PROVIDER is bedrock");
      need("AI_MODEL", "AI_PROVIDER is bedrock and no model id is assumed");
      return;
  }
}
