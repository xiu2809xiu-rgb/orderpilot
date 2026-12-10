import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Logger } from "@nestjs/common";
import {
  readerResultSchema,
  type ReaderFailure,
  type ReaderLimits,
  type ReaderResult,
} from "./reader-messages.js";

/** The child's entry, beside this file: from the source tree in the tests, from dist in the image, where the build copies it. */
const CHILD_ENTRY = new URL("./pdf-reader-child.mjs", import.meta.url);

/** How long a killed child is waited for before it is given up on. */
const EXIT_WAIT_MS = 5_000;

export interface ReaderSettings extends ReaderLimits {
  /** The deadline for one read, after which the process is killed. */
  readonly timeoutMs: number;
  /** The child's V8 heap limit, in MiB. */
  readonly heapMb: number;
}

/** The read ended with no answer: it ran past the deadline, the process died, or it sent something it should not. */
export class ReaderFailedError extends Error {
  constructor(
    readonly code: ReaderFailure,
    detail: string,
  ) {
    super(`The PDF reader failed (${code}): ${detail}`);
    this.name = "ReaderFailedError";
  }
}

/**
 * Reads a PDF in a child process. Untrusted bytes are parsed there and
 * nowhere else: a small compressed stream can ask for gigabytes outside the V8
 * heap, which a worker thread's limit would not bound, and a dead child costs
 * one read, never the API.
 *
 * The child lives for one read. It has the bytes and the caps in one message,
 * answers with one, and is killed when it has, when the deadline passes, when
 * it exits with no answer, or when it sends anything the schema does not
 * accept. Reads take turns: one child at a time per API process.
 */
export class PdfReaderProcess {
  private readonly logger = new Logger(PdfReaderProcess.name);
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly settings: ReaderSettings,
    /** The file the child runs. Only a test points it elsewhere. */
    private readonly entry: URL = CHILD_ENTRY,
  ) {}

  read(bytes: Uint8Array): Promise<ReaderResult> {
    const run = this.tail.then(
      () => this.readOne(bytes),
      () => this.readOne(bytes),
    );
    this.tail = run.catch(() => undefined);
    return run;
  }

  private readOne(bytes: Uint8Array): Promise<ReaderResult> {
    return new Promise<ReaderResult>((resolve, reject) => {
      const { timeoutMs, heapMb, ...limits } = this.settings;
      // No stdio: pdf.js prints warnings the API has no use for. An empty
      // environment: the child needs none of the API's secrets.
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
        const parsed = readerResultSchema.safeParse(raw);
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
              findings: message.findings,
            });
          });
        } else if (message.pages.length > limits.maxPages) {
          fail("bad_output", "more pages than the cap");
        } else {
          finish(() => {
            resolve({ kind: "read", pages: message.pages });
          });
        }
      });
      child.on("error", (error) => {
        fail("crashed", `${error.name} starting the process`);
      });
      child.on("exit", (code, signal) => {
        // A process that exits after its answer was taken is the normal end.
        fail(
          "crashed",
          `the process ended with ${signal ?? String(code)} and no answer`,
        );
      });
      child.send(
        { type: "read", bytes: new Uint8Array(bytes), caps: limits },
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
        this.logger.error("A PDF reader process did not exit after SIGKILL");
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
