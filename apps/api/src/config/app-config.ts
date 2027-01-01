import type { z } from "zod";
import type {
  AiProvider,
  DataOrigin,
  DocumentKind,
  DocumentType,
} from "@orderpilot/shared";
import type { BusinessCentralSettings } from "../modules/connectors/business-central/business-central-settings.js";
import { ConfigError } from "./config-error.js";
import { envSchema, type Env } from "./env.schema.js";
import { buildMailSettings, type MailSettings } from "./mail-settings.js";
import { buildBusinessCentralSettings } from "./master-data-settings.js";

/**
 * The typed configuration. Built once at start-up from the environment, then
 * injected. Nothing else reads `process.env`.
 *
 * Safety rules key off `appEnv`, never `NODE_ENV`.
 */
export class AppConfig {
  readonly appEnv: Env["APP_ENV"];
  readonly nodeEnv: Env["NODE_ENV"];
  readonly demoMode: boolean;
  readonly demoStoryline: boolean;
  readonly gitSha: string | null;

  readonly http: {
    readonly host: string;
    readonly port: number;
    readonly trustProxyHops: number;
    readonly corsOrigins: readonly string[];
    readonly swaggerEnabled: boolean;
  };

  readonly rateLimit: {
    readonly windowSeconds: number;
    readonly maxRequests: number;
  };

  readonly auth: {
    readonly jwtSecret: string;
    readonly accessTokenTtlSeconds: number;
    readonly refreshTokenTtlSeconds: number;
    readonly cookieSecure: boolean;
    readonly rateLimitMaxRequests: number;
    /** Null means the seeded accounts have no password. */
    readonly demoPassword: string | null;
  };

  readonly logLevel: Env["LOG_LEVEL"];

  readonly monitoring: {
    /** Null means traces and metrics are made but never leave the process. */
    readonly otlpEndpoint: string | null;
    /** Null means /metrics is switched off. */
    readonly metricsToken: string | null;
    /** Null means no error is ever sent to Sentry. */
    readonly sentryDsn: string | null;
  };

  readonly governance: {
    /** Null means a bank-detail comparison fails closed. */
    readonly bankFingerprintKey: string | null;
    /**
     * True only when APPROVER_GROUP is "on": any one of the approver group
     * decides. Temporary (ADR 0056); off keeps the old chain.
     */
    readonly approverGroup: boolean;
    /** True only when APPROVAL_LIMITS is "on": the group's limits apply. */
    readonly approvalLimits: boolean;
  };

  /**
   * The AI gateway's settings (P-17). The secrets here are for the providers
   * only: nothing prints this block, and no route returns it.
   */
  readonly ai: {
    /** The AI_PROVIDER setting, which is also what the usage record stores. */
    readonly provider: Env["AI_PROVIDER"];
    /** What area 4's data-to-AI policy sees: gemini and groq are openai-compatible. */
    readonly kind: AiProvider;
    /** The chosen provider's key. Null for the mock, Bedrock, or a local server with none. */
    readonly apiKey: string | null;
    /** Only for openai-compatible. The gemini and groq presets carry their own. */
    readonly baseUrl: string | null;
    /** Null only for the mock. */
    readonly model: string | null;
    /** Falls back to the model. */
    readonly visionModel: string | null;
    readonly structuredOutput: Env["AI_STRUCTURED_OUTPUT"];
    /** Claude only: output_config.effort. */
    readonly effort: Env["AI_EFFORT"];
    readonly timeoutMs: number;
    readonly maxAttempts: number;
    readonly maxToolSteps: number;
    readonly maxImagesPerRequest: number;
    readonly maxOutputTokens: number;
    readonly dailyCallLimit: number;
    /** Dollars with two decimals, as written. */
    readonly dailyCostLimitUsd: string;
    /** Decimal strings, USD per million tokens. */
    readonly priceInputUsdPerMtok: string;
    readonly priceOutputUsdPerMtok: string;
    /** The prices of a call with page images, or null to cost it at the prices above. */
    readonly visionPrices: {
      readonly inputUsdPerMtok: string;
      readonly outputUsdPerMtok: string;
    } | null;
    /** Null unless the provider is bedrock. */
    readonly bedrock: {
      readonly region: string;
      readonly accessKeyId: string;
      readonly secretAccessKey: string;
      readonly sessionToken: string | null;
    } | null;
  };

  /**
   * What the stored data is: DATA_ORIGIN, and "synthetic" when it is unset or
   * blank, which APP_ENV=production refuses. Spark declares it to the AI
   * destination check, so it must be true.
   */
  readonly dataOrigin: DataOrigin;

  readonly spark: {
    readonly questionsPerMinute: number;
    readonly questionsPerDay: number;
  };

  /** Where a message goes and from whom (P-87 step 2). Holds no secret and is never logged. */
  readonly mail: MailSettings;

  /**
   * Where the Business Central kinds come from (P-20). `businessCentral` is
   * null unless the source needs it, and holds the secret as a `Secret`.
   */
  readonly masterData: {
    readonly source: Env["MASTER_DATA_SOURCE"];
    readonly businessCentral: BusinessCentralSettings | null;
  };

  /** What the connectors' write path needs (P-20 step 3b). */
  readonly connectors: { readonly writeApprovalMinutes: number };

  readonly database: { readonly url: string };
  readonly redis: { readonly url: string };
  /** Whether the API works through the queues, as the worker does (ADR 0111). Read it through RunningProcess. */
  readonly apiRunsJobs: boolean;
  readonly workflows: {
    readonly sweepSeconds: number;
    /** True only when SALES_APPROVAL is "on": a sales order waits for an approver before its PI. */
    readonly salesApproval: boolean;
    /** The months of cover an SPR's suggested quantity aims for; null suggests none (A-17). */
    readonly sprTargetCoverMonths: number | null;
  };

  readonly auditPacks: {
    /** The papers an auditor asks for with an invoice. Any one kind of an entry meets it. */
    readonly papers: readonly (readonly DocumentType[])[];
  };

  readonly events: {
    /** False: nothing delivers the events in the outbox (ADR 0111). They are stored and wait. A test delivers them itself. */
    readonly deliveryEnabled: boolean;
  };

  readonly documents: {
    readonly uploadsPerHour: number;
    readonly uploadsPerDay: number;
    /** Days an unconfirmed upload is kept (ADR 0090); 0 is off. */
    readonly retentionDays: number;
    /** Days an unconfirmed upload nobody stated to be synthetic is kept; 0 is off. */
    readonly realRetentionDays: number;
    /** The largest body the upload takes for each kind of file (ADR 0082). */
    readonly maxBytes: Readonly<Record<DocumentKind, number>>;
    /** Reading the text of a stored PDF (P-18, step 2). */
    readonly read: {
      /** False: nothing consumes the read job and no sweep runs. A test turns it on itself. */
      readonly enabled: boolean;
      readonly maxPages: number;
      readonly maxChars: number;
      readonly maxItemsPerPage: number;
      /** For a spreadsheet or CSV: the most rows of one sheet, and cells of all of them. */
      readonly maxRows: number;
      readonly maxCells: number;
      readonly maxStreamBytes: number;
      readonly maxUnpackedBytes: number;
      /** The most pixels one image of a PDF may declare, from the vision megapixel cap (ADR 0085). */
      readonly maxImagePixels: number;
      readonly timeoutMs: number;
      readonly heapMb: number;
    };
    /** Pictures read by a vision model (ADR 0085). */
    readonly vision: {
      readonly maxPages: number;
      readonly longEdge: number;
      readonly maxMegapixels: number;
      readonly maxImageBytes: number;
      readonly renderTimeoutMs: number;
      readonly heapMb: number;
      /** How long one run may spend over all its pages before it stops and keeps what it stored. */
      readonly budgetMs: number;
      readonly concurrency: number;
    };
  };

  readonly storage: {
    /** Null means AWS S3 itself. */
    readonly endpoint: string | null;
    readonly region: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
    readonly bucket: string;
    readonly forcePathStyle: boolean;
    readonly createBucket: boolean;
  };

  private constructor(env: Env) {
    this.appEnv = env.APP_ENV;
    this.nodeEnv = env.NODE_ENV;
    this.demoMode = env.DEMO_MODE;
    this.demoStoryline = env.DEMO_STORYLINE;
    this.gitSha = env.GIT_SHA ?? null;
    this.http = {
      host: env.API_HOST,
      port: env.API_PORT,
      trustProxyHops: env.TRUST_PROXY_HOPS,
      corsOrigins: env.CORS_ORIGINS,
      swaggerEnabled: env.SWAGGER_ENABLED ?? env.APP_ENV !== "production",
    };
    this.rateLimit = {
      windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
      maxRequests: env.RATE_LIMIT_MAX_REQUESTS,
    };
    this.auth = {
      jwtSecret: env.JWT_SECRET,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
      cookieSecure: env.COOKIE_SECURE,
      rateLimitMaxRequests: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
      demoPassword: env.DEMO_PASSWORD ?? null,
    };
    this.logLevel = env.LOG_LEVEL;
    this.monitoring = {
      otlpEndpoint:
        env.OTEL_EXPORTER_OTLP_ENDPOINT?.replace(/\/+$/, "") ?? null,
      metricsToken: env.METRICS_TOKEN ?? null,
      sentryDsn: env.SENTRY_DSN ?? null,
    };
    this.governance = {
      bankFingerprintKey: env.BANK_FINGERPRINT_KEY ?? null,
      approverGroup: env.APPROVER_GROUP === "on",
      approvalLimits: env.APPROVAL_LIMITS === "on",
    };
    this.ai = aiSettings(env);
    this.dataOrigin = env.DATA_ORIGIN ?? "synthetic";
    this.spark = {
      questionsPerMinute: env.SPARK_QUESTIONS_PER_MINUTE,
      questionsPerDay: env.SPARK_QUESTIONS_PER_DAY,
    };
    this.mail = buildMailSettings(env);
    this.masterData = {
      source: env.MASTER_DATA_SOURCE,
      businessCentral: buildBusinessCentralSettings(env),
    };
    this.connectors = {
      writeApprovalMinutes: env.CONNECTOR_WRITE_APPROVAL_MINUTES,
    };
    this.database = { url: env.DATABASE_URL };
    this.redis = { url: env.REDIS_URL };
    this.apiRunsJobs = env.API_RUNS_JOBS;
    this.workflows = {
      sweepSeconds: env.WORKFLOW_SWEEP_SECONDS,
      salesApproval: env.SALES_APPROVAL === "on",
      sprTargetCoverMonths: env.SPR_TARGET_COVER_MONTHS ?? null,
    };
    this.auditPacks = { papers: env.AUDIT_PACK_PAPERS };
    this.events = { deliveryEnabled: env.EVENT_DELIVERY_ENABLED };
    this.documents = {
      uploadsPerHour: env.DOCUMENT_UPLOADS_PER_HOUR,
      uploadsPerDay: env.DOCUMENT_UPLOADS_PER_DAY,
      retentionDays: env.DOCUMENT_RETENTION_DAYS,
      realRetentionDays: env.DOCUMENT_REAL_RETENTION_DAYS,
      maxBytes: {
        pdf: env.DOCUMENT_MAX_PDF_MB * 1_048_576,
        png: env.DOCUMENT_MAX_IMAGE_MB * 1_048_576,
        jpeg: env.DOCUMENT_MAX_IMAGE_MB * 1_048_576,
        xlsx: env.DOCUMENT_MAX_XLSX_MB * 1_048_576,
        csv: env.DOCUMENT_MAX_CSV_MB * 1_048_576,
      },
      read: {
        enabled: env.DOCUMENT_READ_ENABLED,
        maxPages: env.DOCUMENT_READ_MAX_PAGES,
        maxChars: env.DOCUMENT_READ_MAX_CHARS,
        maxItemsPerPage: env.DOCUMENT_READ_MAX_ITEMS_PER_PAGE,
        maxRows: env.DOCUMENT_READ_MAX_ROWS,
        maxCells: env.DOCUMENT_READ_MAX_CELLS,
        maxStreamBytes: env.DOCUMENT_READ_MAX_STREAM_MB * 1_048_576,
        maxUnpackedBytes: env.DOCUMENT_READ_MAX_UNPACKED_MB * 1_048_576,
        maxImagePixels: env.DOCUMENT_VISION_MAX_MEGAPIXELS * 1_000_000,
        timeoutMs: env.DOCUMENT_READ_TIMEOUT_SECONDS * 1_000,
        heapMb: env.DOCUMENT_READ_HEAP_MB,
      },
      vision: {
        maxPages: env.DOCUMENT_VISION_MAX_PAGES,
        longEdge: env.DOCUMENT_VISION_LONG_EDGE,
        maxMegapixels: env.DOCUMENT_VISION_MAX_MEGAPIXELS,
        maxImageBytes: env.DOCUMENT_VISION_MAX_IMAGE_KB * 1_000,
        renderTimeoutMs: env.DOCUMENT_VISION_RENDER_SECONDS * 1_000,
        heapMb: env.DOCUMENT_VISION_HEAP_MB,
        budgetMs: env.DOCUMENT_VISION_BUDGET_SECONDS * 1_000,
        concurrency: env.DOCUMENT_VISION_CONCURRENCY,
      },
    };
    this.storage = {
      endpoint: env.S3_ENDPOINT ?? null,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      bucket: env.S3_BUCKET,
      forcePathStyle: env.S3_FORCE_PATH_STYLE ?? env.S3_ENDPOINT !== undefined,
      createBucket: env.S3_CREATE_BUCKET,
    };
  }

  get isProduction(): boolean {
    return this.appEnv === "production";
  }

  /**
   * Parses the environment. On failure the error names every problem and the
   * file to create, and never repeats a value (it could be a secret).
   */
  static fromEnv(env: NodeJS.ProcessEnv, hints?: ConfigHints): AppConfig {
    const result = envSchema.safeParse(env);
    if (!result.success) {
      throw new ConfigError(describeProblems(result.error, env, hints));
    }
    return new AppConfig(result.data);
  }
}

/** The settings of the chosen provider. The schema has already checked that they are there. */
function aiSettings(env: Env): AppConfig["ai"] {
  const provider = env.AI_PROVIDER;
  const apiKeys = {
    mock: null,
    gemini: env.GEMINI_API_KEY ?? null,
    groq: env.GROQ_API_KEY ?? null,
    "openai-compatible": env.AI_API_KEY ?? null,
    bedrock: null,
    anthropic: env.ANTHROPIC_API_KEY ?? null,
  } as const;
  const bedrock =
    provider === "bedrock" &&
    env.AI_BEDROCK_REGION !== undefined &&
    env.AI_BEDROCK_ACCESS_KEY_ID !== undefined &&
    env.AI_BEDROCK_SECRET_ACCESS_KEY !== undefined
      ? {
          region: env.AI_BEDROCK_REGION,
          accessKeyId: env.AI_BEDROCK_ACCESS_KEY_ID,
          secretAccessKey: env.AI_BEDROCK_SECRET_ACCESS_KEY,
          sessionToken: env.AI_BEDROCK_SESSION_TOKEN ?? null,
        }
      : null;
  return {
    provider,
    kind:
      provider === "mock" || provider === "bedrock" || provider === "anthropic"
        ? provider
        : "openai-compatible",
    apiKey: apiKeys[provider],
    baseUrl:
      provider === "openai-compatible" ? (env.AI_BASE_URL ?? null) : null,
    model: provider === "mock" ? null : (env.AI_MODEL ?? null),
    visionModel:
      provider === "mock"
        ? null
        : (env.AI_VISION_MODEL ?? env.AI_MODEL ?? null),
    structuredOutput: env.AI_STRUCTURED_OUTPUT,
    effort: env.AI_EFFORT,
    timeoutMs: env.AI_TIMEOUT_MS,
    maxAttempts: env.AI_MAX_ATTEMPTS,
    maxToolSteps: env.AI_MAX_TOOL_STEPS,
    maxImagesPerRequest: env.AI_MAX_IMAGES_PER_REQUEST,
    maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
    dailyCallLimit: env.AI_DAILY_CALL_LIMIT,
    dailyCostLimitUsd: env.AI_DAILY_COST_LIMIT_USD,
    priceInputUsdPerMtok: env.AI_PRICE_INPUT_USD_PER_MTOK,
    priceOutputUsdPerMtok: env.AI_PRICE_OUTPUT_USD_PER_MTOK,
    visionPrices:
      env.AI_VISION_PRICE_INPUT_USD_PER_MTOK !== undefined &&
      env.AI_VISION_PRICE_OUTPUT_USD_PER_MTOK !== undefined
        ? {
            inputUsdPerMtok: env.AI_VISION_PRICE_INPUT_USD_PER_MTOK,
            outputUsdPerMtok: env.AI_VISION_PRICE_OUTPUT_USD_PER_MTOK,
          }
        : null,
    bedrock,
  };
}

/** Where the values come from, so the error can say which file to create. */
export interface ConfigHints {
  /** The file to create: the root `.env`. */
  readonly createFile: string;
  /** Every file the API reads, first read first. */
  readonly readFiles: readonly string[];
}

function describeProblems(
  error: z.ZodError,
  env: NodeJS.ProcessEnv,
  hints: ConfigHints | undefined,
): string {
  const lines = error.issues.map((issue) => {
    const name = issue.path.join(".") || "(environment)";
    const state = env[name] === undefined ? "is missing. " : "";
    return `  - ${name}: ${state}${issue.message}`;
  });
  const create = hints
    ? `Create ${hints.createFile} by copying .env.example, set the variables above, and start again.\nThe API reads ${hints.readFiles.join(", then ")}, and never overrides what the shell sets.`
    : "Copy .env.example to .env at the repository root, set the variables above, and start again.";
  return [
    "OrderPilot API cannot start. The environment is not valid:",
    ...lines,
    "",
    create,
  ].join("\n");
}
