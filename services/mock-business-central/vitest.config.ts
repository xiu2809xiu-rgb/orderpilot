import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromSource = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // CI runs the tests before the build, so read the workspace packages from
      // source, as tsc does.
      "@orderpilot/shared": fromSource("../../packages/shared/src/index.ts"),
      "@orderpilot/synthetic-data": fromSource(
        "../../packages/synthetic-data/src/index.ts",
      ),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
