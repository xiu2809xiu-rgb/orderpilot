// "broken-0115": the close button stands 12 px too low, for a mouse and for a finger.
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const put = (file, was, now) => {
  const text = readFileSync(file, "utf8");
  if (text.split(was).length !== 2)
    throw new Error(`the place is not there once: ${was}`);
  writeFileSync(file, text.split(was).join(now));
  console.log("broken", was, "->", now);
};
if (variant === "broken-0115") {
  put(
    "apps/web/src/components/ui/dialog.tsx",
    "absolute top-4 right-4",
    "absolute top-7 right-4",
  );
  put(
    "apps/web/src/app/shell/PaletteDialog.tsx",
    "[&>[data-slot=dialog-close]]:top-0.5",
    "[&>[data-slot=dialog-close]]:top-3.5",
  );
}
