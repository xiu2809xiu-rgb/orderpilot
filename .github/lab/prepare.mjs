// "first": this branch's tests on main's sources. "broken-lines": only the first line of an item is counted.
// "broken-task": the send says that the task is done and leaves it open.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const put = (file, was, now) => {
  const text = readFileSync(file, "utf8");
  if (text.split(was).length !== 2)
    throw new Error(`the place is not there once: ${was}`);
  writeFileSync(file, text.split(was).join(now));
  console.log("broken", was.replaceAll("\n", " "), "->", now);
};
if (variant === "first") {
  execFileSync("git", ["apply", "--whitespace=nowarn", "first.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
if (variant === "broken-lines")
  put(
    "apps/api/src/modules/drafts/domain/revision-request.ts",
    "lines.filter((line) => line.itemNo === itemNo).map((l) => l.quantity)",
    "lines.filter((line) => line.itemNo === itemNo).slice(0, 1).map((l) => l.quantity)",
  );
if (variant === "broken-task") {
  const file = "apps/web/src/features/drafts/useFinishAsked.ts";
  put(
    file,
    "await workflowsCompleteTask(task.id).then(",
    "await Promise.resolve(workflowsCompleteTask).then(",
  );
}
