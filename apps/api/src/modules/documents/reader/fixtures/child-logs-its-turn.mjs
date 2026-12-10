// A test stand-in for the reader's child: it writes to a log when it starts
// and when it ends, and says how many earlier children of the same log were
// still running when it began, so that a test can tell reads that take turns
// from reads that overlap. The bytes it is given hold the log's path and its name.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

process.once("message", (message) => {
  const { log, name } = JSON.parse(Buffer.from(message.bytes).toString("utf8"));
  // The process ids live in a file of their own, so the log holds only what a test compares.
  const pids = `${log}.pids`;
  const earlier = existsSync(pids)
    ? readFileSync(pids, "utf8")
        .split("\n")
        .filter(Boolean)
        .map(Number)
        .filter(alive).length
    : 0;
  appendFileSync(pids, `${String(process.pid)}\n`);
  appendFileSync(
    log,
    `${name} started with ${String(earlier)} earlier processes running\n`,
  );
  setTimeout(() => {
    appendFileSync(log, `${name} ended\n`);
    process.send({ type: "result", outcome: "read", pages: [] }, () => {
      process.exit(0);
    });
  }, 400);
});
