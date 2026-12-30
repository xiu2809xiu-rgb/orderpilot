import { parseArgs } from "node:util";
import { SPARK_QUESTIONS } from "./questions/index.js";
import type { SparkQuestion } from "./spark-question.js";

// What somebody typed after `pnpm eval:spark`, and whether it may be done.

export interface RunOptions {
  /** Say what is asked, and ask nothing. */
  readonly list: boolean;
  /** Write the page of the questions, and ask nothing. */
  readonly page: boolean;
  /** The app to ask, such as "http://localhost:3000". */
  readonly api: string;
  readonly questions: readonly SparkQuestion[];
}

/** Said to the person as it stands: they can do something about it. */
export class NotLikeThis extends Error {}

const ON_THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function optionsOf(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): RunOptions {
  const { api, list, only, page } = valuesOf(argv);
  const wanted = only.flatMap((ids) => ids.split(","));
  const unknown = wanted.find(
    (id) => !SPARK_QUESTIONS.some((question) => question.id === id),
  );
  if (unknown !== undefined) {
    throw new NotLikeThis(
      `There is no question "${unknown}". pnpm eval:spark --list shows them all.`,
    );
  }
  const options: RunOptions = {
    list,
    page,
    api: addressOf(api ?? `http://localhost:${env.API_PORT ?? "3000"}`),
    questions:
      wanted.length === 0
        ? SPARK_QUESTIONS
        : SPARK_QUESTIONS.filter(({ id }) => wanted.includes(id)),
  };
  const asks = !list && !page;
  if (asks && env.CI !== undefined && !["", "0", "false"].includes(env.CI)) {
    throw new NotLikeThis(
      "CI is set. A person runs pnpm eval:spark; CI asks the same questions of the Mock AI in its own test.",
    );
  }
  return options;
}

function valuesOf(argv: readonly string[]) {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        api: { type: "string" },
        only: { type: "string", multiple: true, default: [] },
        list: { type: "boolean", default: false },
        page: { type: "boolean", default: false },
      },
    });
    return values;
  } catch (error) {
    throw new NotLikeThis(error instanceof Error ? error.message : "Unknown");
  }
}

/**
 * Only an app on this computer: a run writes conversations and uploads into it,
 * and the live demo is somebody else's to use.
 */
function addressOf(typed: string): string {
  const url = URL.canParse(typed) ? new URL(typed) : null;
  if (url === null || !ON_THIS_COMPUTER.has(url.hostname)) {
    throw new NotLikeThis(
      `"${typed}" is not an address on this computer. Run the app here, with pnpm dev, and ask it here.`,
    );
  }
  return url.origin;
}
