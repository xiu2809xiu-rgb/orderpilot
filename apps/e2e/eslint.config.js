// The shared OrderPilot config. The root config is not read for files in this
// folder, so the end-to-end package carries its own.
import { orderpilot } from "@orderpilot/eslint-config";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  // Written by Playwright on every run.
  globalIgnores([
    ".auth/",
    "pictures-out/",
    "playwright-report/",
    "test-results/",
  ]),
  orderpilot({ tsconfigRootDir: import.meta.dirname }),
  {
    name: "orderpilot/one-axe",
    ignores: ["src/axe.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          name: "@axe-core/playwright",
          message:
            "Use checkPage or expectNoAxeFaults from src/index.ts: axe alone says nothing of the words that it could not judge.",
        },
      ],
    },
  },
);
