// The promptfoo provider of the accuracy harness (ADR 0093). It is not a model:
// it asks one long-lived process (apps/api/eval/eval-cli.ts, run with the API's
// own tsx) to read a PDF with the Mock AI rules and score it against its ground
// truth. That process gets no environment but the few variables a program
// needs to start, so a key in the shell can never reach it.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const API = fileURLToPath(new URL("../../apps/api/", import.meta.url));
const TSX = fileURLToPath(
  new URL("../../apps/api/node_modules/tsx/dist/cli.mjs", import.meta.url),
);
const KEEP = [
  "PATH",
  "Path",
  "SystemRoot",
  "TEMP",
  "TMP",
  "HOME",
  "USERPROFILE",
];

class ScoreProcess {
  #child = null;
  #pending = new Map();
  #failure = null;

  #start() {
    const env = Object.fromEntries(
      KEEP.filter((k) => process.env[k] !== undefined).map((k) => [
        k,
        process.env[k],
      ]),
    );
    const child = spawn(process.execPath, [TSX, "eval/eval-cli.ts", "serve"], {
      cwd: API,
      env,
      stdio: ["pipe", "pipe", "inherit"],
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      let reply;
      try {
        reply = JSON.parse(line);
      } catch {
        return;
      }
      const wait = this.#pending.get(reply.caseId);
      if (wait === undefined) return;
      this.#pending.delete(reply.caseId);
      if (reply.ok === true) {
        const body = { ...reply };
        delete body.ok;
        wait.resolve(JSON.stringify(body));
      } else {
        wait.reject(new Error(reply.error ?? "the scoring process failed"));
      }
    });
    child.on("exit", (code) => {
      this.#failure = new Error(
        `the scoring process ended with ${String(code)}`,
      );
      for (const wait of this.#pending.values()) wait.reject(this.#failure);
      this.#pending.clear();
      this.#child = null;
    });
    this.#child = child;
  }

  score(caseId) {
    if (this.#child === null) {
      this.#failure = null;
      this.#start();
    }
    return new Promise((resolve, reject) => {
      this.#pending.set(caseId, { resolve, reject });
      this.#child.stdin.write(`${caseId}\n`);
    });
  }

  close() {
    this.#child?.stdin.end();
  }
}

const process_ = new ScoreProcess();

export default class MockExtractionProvider {
  id() {
    return "mock-ai-rule-reader";
  }

  async callApi(_prompt, context) {
    const caseId = context?.vars?.caseId;
    if (typeof caseId !== "string") return { error: "the test has no caseId" };
    try {
      return { output: await process_.score(caseId) };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : "unknown error",
      };
    }
  }
}
