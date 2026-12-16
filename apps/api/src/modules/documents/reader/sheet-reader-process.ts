import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Logger } from "@nestjs/common";
import type { DocumentKind } from "@orderpilot/shared";
import { ReaderFailedError } from "./pdf-reader-process.js";
import type { ReaderFailure } from "./reader-messages.js";
import {
  sheetResultSchema,
  type SheetReaderLimits,
  type SheetReadResult,
} from "./sheet-reader-messages.js";

const CHILD_ENTRY = new URL("./sheet-reader-child.mjs", import.meta.url);

/** How long a killed child is waited for before it is given up on. */
const EXIT_WAIT_MS = 5_000;

export interface SheetReaderSettings extends SheetReaderLimits {
  readonly timeoutMs: number;
  readonly heapMb: number;
}

/**
 * Reads an XLSX or a CSV in a child process, as the PDF reader does a PDF
 * (ADR 0076, ADR 0082): the bytes are parsed there and nowhere else, the child
 * lives for one read, has an empty environment, and is killed when it has
 * answered, at the deadline, when it exits with no answer, or when it sends
 * anything the schema does not accept. Reads take turns.
 */
export class SheetReaderProcess {
  private readonly logger = new Logger(SheetReaderProcess.name);
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly settings: SheetReaderSettings,
    /** The file the child runs. Only a test points it elsewhere. */
    private readonly entry: URL = CHILD_ENTRY,
  ) {}

  read(kind: "xlsx" | "csv", bytes: Uint8Array): Promise<SheetReadResult> {
    const run = this.tail.then(
      () => this.readOne(kind, bytes),
      () => this.readOne(kind, bytes),
    );
    this.tail = run.catch(() => undefined);
    return run;
  }

  private readOne(
    kind: Extract<DocumentKind, "xlsx" | "csv">,
    bytes: Uint8Array,
  ): Promise<SheetReadResult> {
    return new Promise<SheetReadResult>((resolve, reject) => {
      const { timeoutMs, heapMb, ...limits } = this.settings;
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
        const parsed = sheetResultSchema.safeParse(raw);
        if (!parsed.success) {
          fail("bad_output", "a message that is not a result");
          return;
        }
        const message = parsed.data;
        if (message.outcome === "error") {
          fail("reader_error", message.code);
        } else if (message.outcome === "refused") {
          finish(() => {
            resolve({ kind: "refused", code: message.code });
          });
        } else if (
          message.pages.length > limits.maxPages ||
          message.pages.reduce((sum, p) => sum + p.cells.length, 0) >
            limits.maxCells
        ) {
          fail("bad_output", "more sheets or cells than the cap");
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
        fail(
          "crashed",
          `the process ended with ${signal ?? String(code)} and no answer`,
        );
      });
      child.send(
        { type: "read", kind, bytes: new Uint8Array(bytes), caps: limits },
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
        this.logger.error("A sheet reader process did not exit after SIGKILL");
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
