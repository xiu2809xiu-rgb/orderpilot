// "old-days": the test as main has it. "broken-0115": the close button stands 12 px too low.
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const put = (file, was, now) => {
  const text = readFileSync(file, "utf8");
  if (text.split(was).length !== 2)
    throw new Error(`the place is not there once: ${was}`);
  writeFileSync(file, text.split(was).join(now));
  console.log("broken", was, "->", now);
};
const test = "apps/api/test/http/workflows.test.ts";
if (variant === "old-days") {
  put(
    test,
    'new Date("2099-01-15T02:00:00Z")',
    'new Date("2027-01-15T02:00:00Z")',
  );
  put(test, 'startsWith("SPR-20990115-")', 'startsWith("SPR-20270115-")');
  put(test, 'toBe("SPR-20990115-0001")', 'toBe("SPR-20270115-0001")');
}
if (variant === "broken-0115") {
  put(
    "apps/web/src/components/ui/dialog.tsx",
    "absolute top-4 right-4",
    "absolute top-7 right-4",
  );
  put(
    "apps/web/src/components/ui/dialog.tsx",
    "pointer-coarse:top-1.5",
    "pointer-coarse:top-4.5",
  );
}
