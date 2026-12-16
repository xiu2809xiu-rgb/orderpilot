import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Logger } from "@nestjs/common";
import { ReaderFailedError } from "./pdf-reader-process.js";
import type { ReaderFailure } from "./reader-messages.js";
import {
  pageImageResultSchema,
  type PageImageCaps,
  type PageImagePdfLimits,
  type PageImageResult,
} from "./page-image-messages.js";

const CHILD_ENTRY = new URL("./page-image-child.mjs", import.meta.url);

/** How long a killed child is waited for before it is given up on. */
const EXIT_WAIT_MS = 5_000;

export interface PageImageSettings extends PageImageCaps {
  readonly timeoutMs: number;
  readonly heapMb: number;
  /** What a PDF page is opened under: the reader's own limits. */
  readonly pdf: PageImagePdfLimits;
}

/** What the child is asked to do: turn a picture, or draw one page of a PDF. */
type PageImageRequest =
  | { readonly kind: "png" | "jpeg" }
  | { readonly kind: "pdf"; readonly pageNo: number };

/**
 * Turns a PNG or a JPEG, or one page of a scanned PDF, into the picture a
 * vision model is shown, in a child process, as the PDF reader reads a PDF
 * (ADR 0076, ADR 0085): the bytes are parsed there and nowhere else, the child
 * lives for one read, has an empty environment, and is killed when it has
 * answered, at the deadline, when it exits with no answer, or when it sends
 * anything the schema does not accept. Reads take turns.
 */
export class PageImageProcess {
  private readonly logger = new Logger(PageImageProcess.name);
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly settings: PageImageSettings,
    /** The file the child runs. Only a test points it elsewhere. */
    private readonly entry: URL = CHILD_ENTRY,
  ) {}

  read(kind: "png" | "jpeg", bytes: Uint8Array): Promise<PageImageResult> {
    return this.queued({ kind }, bytes);
  }

  /** One page of a PDF, counting from 1. Its checks run in the child before anything is drawn. */
  readPdfPage(bytes: Uint8Array, pageNo: number): Promise<PageImageResult> {
    return this.queued({ kind: "pdf", pageNo }, bytes);
  }

  private queued(
    request: PageImageRequest,
    bytes: Uint8Array,
  ): Promise<PageImageResult> {
    const run = this.tail.then(
      () => this.readOne(request, bytes),
      () => this.readOne(request, bytes),
    );
    this.tail = run.catch(() => undefined);
    return run;
  }

  private readOne(
    request: PageImageRequest,
    bytes: Uint8Array,
  ): Promise<PageImageResult> {
    return new Promise<PageImageResult>((resolve, reject) => {
      const { timeoutMs, heapMb, pdf, ...limits } = this.settings;
      const child = fork(fileURLToPath(this.entry), [], {
        execArgv: [`--max-old-space-size=${String(heapMb)}`],
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        serialization: "advanced",
        env: {},
      });
      let settled = false;
      const finish = (outcome: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        void this.end(child).then(outcome);
      };
      const fail = (code: ReaderFailure, detail: string): void => {
        finish(() => {
          reject(new ReaderFailedError(code, detail));
        });
      };
      const deadline = setTimeout(() => {
        fail("timed_out", `no answer within ${String(timeoutMs)} ms`);
      }, timeoutMs);

      child.on("message", (raw: unknown) => {
        const parsed = pageImageResultSchema.safeParse(raw);
        if (!parsed.success) {
          fail("bad_output", "a message that is not a result");
          return;
        }
        const message = parsed.data;
        if (message.outcome === "error") {
          fail("reader_error", message.code);
        } else if (message.outcome === "refused") {
          finish(() => {
            resolve({
              kind: "refused",
              code: message.code,
              findings: message.findings ?? [],
            });
          });
        } else {
          finish(() => {
            resolve({
              kind: "image",
              image: {
                mediaType: message.mediaType,
                width: message.width,
                height: message.height,
                sourceWidth: message.sourceWidth,
                sourceHeight: message.sourceHeight,
                bytes: message.bytes,
              },
            });
          });
        }
      });
      child.on("error", (error) => {
        fail("crashed", `${error.name} starting the process`);
      });
      child.on("exit", (code, signal) => {
        fail(
          "crashed",
          `the process ended with ${signal ?? String(code)} and no answer`,
        );
      });
      child.send(
        {
          type: "read",
          ...request,
          bytes: new Uint8Array(bytes),
          caps: limits,
          limits: pdf,
        },
        (error) => {
          if (error) fail("crashed", `${error.name} sending the bytes`);
        },
      );
    });
  }

  /** Kills the child and waits for it to go, so that two reads never overlap. */
  private end(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const give = setTimeout(() => {
        this.logger.error("A page image process did not exit after SIGKILL");
        resolve();
      }, EXIT_WAIT_MS);
      child.once("exit", () => {
        clearTimeout(give);
        resolve();
      });
      child.kill("SIGKILL");
    });
  }
}
