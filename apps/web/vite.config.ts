import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { bundleReport } from "./bundle-report.ts";
import { securityHeaders } from "./security-headers.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");

/** Sends the production security headers from `vite preview`. */
function previewHeaders(sentryDsn: string | undefined): Plugin {
  const headers = securityHeaders(sentryDsn);
  return {
    name: "orderpilot-preview-headers",
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [name, value] of Object.entries(headers)) {
          res.setHeader(name, value);
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Only these names are read from the root .env, never its secrets.
  const env = loadEnv(mode, repoRoot, [
    "API_PORT",
    "WEB_PORT",
    "VITE_SHOW_PLANNED",
  ]);
  // The web app's own env file may hold VITE_SENTRY_DSN; without it the policy stays strict.
  const sentryDsn = loadEnv(mode, import.meta.dirname, "VITE_").VITE_SENTRY_DSN;
  // loadEnv also parses the root .env's NODE_ENV=development and hands it to
  // Vite as the user's choice, which turns a production build into a
  // development one (dev JSX runtime, 282 KB instead of 215 KB). Only the two
  // names above are wanted from that file.
  delete process.env.VITE_USER_NODE_ENV;
  const apiTarget = `http://127.0.0.1:${env.API_PORT ?? "3000"}`;
  const webPort = Number(env.WEB_PORT ?? "5173");
  const proxy = { "/api": { target: apiTarget, changeOrigin: false } };

  // The developer switch for planned features comes from the root .env, in the
  // dev server only. Tests and production builds never see it (the test run
  // stubs it, and the registry ignores it outside development).
  const define =
    mode === "development"
      ? {
          "import.meta.env.VITE_SHOW_PLANNED": JSON.stringify(
            env.VITE_SHOW_PLANNED ?? "",
          ),
        }
      : undefined;

  return {
    define,
    plugins: [
      react(),
      tailwindcss(),
      previewHeaders(sentryDsn),
      bundleReport(repoRoot),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        // Source, not dist: a fresh clone type-checks and tests without a build.
        "@orderpilot/shared": path.resolve(
          repoRoot,
          "packages/shared/src/index.ts",
        ),
      },
    },
    server: { port: webPort, strictPort: true, proxy },
    preview: { port: webPort, strictPort: true, proxy },
    build: {
      // A font inlined as a data: URI would be blocked by font-src 'self'.
      assetsInlineLimit: 0,
      sourcemap: false,
      // The packages of the first load are one big file on purpose;
      // scripts/check-bundle-budget.mjs is the measure that matters, so the
      // generic warning is raised.
      chunkSizeWarningLimit: 800,
      rolldownOptions: {
        output: {
          // Modules run in the order the source imports them, whichever file
          // they are in: zod-setup must run before any shared schema is built
          // (ADR 0015). The groups below do not replace it. The look leans
          // on it too: where two rules weigh the same, the style sheet that
          // came last wins, and two pages look different without this option.
          // But it does not give the sheets the order of the source, and
          // another cut can change theirs with the option on (ADR 0137, #823).
          strictExecutionOrder: true,
          // The first load is two files: the packages, which a change of our
          // code seldom touches, so a returning browser keeps them, and our
          // own code. Left alone, the bundler makes a file of every piece that
          // a later part shares: 54 small files that pack 17 KB worse.
          //
          // The groups must not take in what the first load does without, so
          // both ask for "$initial", what the entry imports. And they must not
          // mix: with one module of ours among the packages, every release
          // sends all of them again. lucide-react goes with our code, because
          // a new icon comes with a change of ours. `pnpm budget` checks this.
          codeSplitting: {
            groups: [
              {
                name: "vendor",
                tags: ["$initial"],
                test: /[\\/]node_modules[\\/](?!.*lucide-react)/,
                priority: 2,
              },
              { name: "web", tags: ["$initial"], priority: 1 },
            ],
          },
          // pdf.js's worker is emitted as .mjs, a type the web server's table
          // does not have: it would send octet-stream, and with nosniff the
          // browser refuses the worker (the Docker build shows it; vite dev
          // and preview send .mjs as a script and hide it). Named .js, the
          // server types it. A types block in the nginx template would replace
          // the whole inherited table, so the name is changed here instead.
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith(".mjs"))
              ? "assets/[name]-[hash].js"
              : "assets/[name]-[hash][extname]",
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
      testTimeout: 15_000,
      // On a laptop with many threads and little free memory, one worker per
      // thread starves the slow axe tests past their limit (build report item
      // bk); six workers passed them all. CI keeps Vitest's default: its 2-CPU
      // runner runs one worker, and its slowest test takes 9 s of the 15
      // (ADR 0040).
      ...(process.env.CI ? {} : { maxWorkers: 6 }),
      css: false,
    },
  };
});
