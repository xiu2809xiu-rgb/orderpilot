import { vi } from "vitest";
import type {
  ResultEventLike,
  SpeechRecognitionConstructor,
  SpeechRecognitionLike,
} from "./speech";

/**
 * A stand-in for the browser's recogniser. It does what a browser does and no
 * more: nothing happens until a test drives it, and the events come in the
 * order a browser sends them (start, audiostart, results, end). stop() and
 * abort() record the call and leave the ending to the test, as a browser
 * does, so a test can also leave `end` out.
 */
export class FakeRecognition implements SpeechRecognitionLike {
  lang = "";
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  // Declared, not defined: a browser without the mode has no such attribute at all, and the
  // fake makes one (set to false, as Chrome starts it) only when it acts like a browser that has it.
  declare processLocally?: boolean;
  onstart: (() => void) | null = null;
  onaudiostart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  onend: (() => void) | null = null;
  running = false;
  readonly calls: string[] = [];

  start(): void {
    // A browser refuses a second start while one runs.
    if (this.running) throw new DOMException("running", "InvalidStateError");
    this.running = true;
    this.calls.push("start");
  }
  stop(): void {
    this.calls.push("stop");
  }
  abort(): void {
    this.calls.push("abort");
    this.running = false;
  }

  /** The browser has the microphone. */
  begin(): void {
    this.onstart?.();
    this.onaudiostart?.();
  }
  speechStarts(): void {
    this.onspeechstart?.();
  }
  /** One result event: each part is [words, final]. */
  hear(...parts: [string, boolean][]): void {
    const results = parts.map(([transcript, isFinal]) => ({
      isFinal,
      length: 1,
      0: { transcript },
    }));
    const event: ResultEventLike = {
      results: Object.assign(results, { length: results.length }),
    };
    this.onresult?.(event);
  }
  /** An error, and the end that follows it. */
  fail(code: string): void {
    this.onerror?.({ error: code });
    this.end();
  }
  end(): void {
    this.running = false;
    this.onend?.();
  }
}

export interface FakeBrowser {
  /** Every recogniser made, in order. */
  instances: FakeRecognition[];
  /** What `install` was called with, one entry per call. */
  installs: unknown[];
  /** What `available` was called with, one entry per call. */
  availableAsked: unknown[];
  /** The language tags `available` was asked about, in order. */
  availableTags: () => string[];
  /** The newest recogniser. */
  latest: () => FakeRecognition;
}

interface FakeOptions {
  /** What available() says, in order and then the last one again. Leave out to act like a browser that has no such function. */
  available?: unknown[] | "throws";
  /** What available() says for one language tag, whatever its place in the list above. */
  availableFor?: Record<string, unknown>;
  /** What install() does. Default: it resolves with true. */
  install?:
    "resolves" | "resolvesNothing" | "resolvesFalse" | "rejects" | "never";
  /** False: the browser has no `processLocally` attribute, as one without the mode does. */
  localMode?: boolean;
  /** True: start() throws InvalidStateError, as a browser does for a recogniser that is running. */
  startThrows?: boolean;
  /** Which global name carries it. Default: the prefixed one, as Chrome and Safari do. */
  name?: "SpeechRecognition" | "webkitSpeechRecognition";
}

/** Puts a fake recogniser on the window. Undo with vi.unstubAllGlobals(). */
export function installFakeSpeech(options: FakeOptions = {}): FakeBrowser {
  const browser: FakeBrowser = {
    instances: [],
    installs: [],
    availableAsked: [],
    availableTags: () =>
      browser.availableAsked.flatMap((given) => {
        const langs: unknown =
          typeof given === "object" && given !== null
            ? Reflect.get(given, "langs")
            : undefined;
        return Array.isArray(langs) ? langs.map(String) : [];
      }),
    latest: () => {
      const found = browser.instances.at(-1);
      if (!found) throw new Error("no recogniser was made");
      return found;
    },
  };
  const answers = Array.isArray(options.available) ? options.available : [];
  let asked = 0;
  class Fake extends FakeRecognition {
    constructor() {
      super();
      browser.instances.push(this);
      if (options.startThrows) this.running = true;
      if (options.localMode !== false) this.processLocally = false;
    }
  }
  const ctor: SpeechRecognitionConstructor = Fake;
  if (options.available !== undefined || options.availableFor !== undefined) {
    ctor.available = (given) => {
      browser.availableAsked.push(given);
      if (options.available === "throws") return Promise.reject(new Error("x"));
      const known = options.availableFor?.[given.langs[0] ?? ""];
      if (known !== undefined) return Promise.resolve(known);
      const answer = answers[Math.min(asked, answers.length - 1)];
      asked += 1;
      return Promise.resolve(answer);
    };
  }
  ctor.install = (given) => {
    browser.installs.push(given);
    if (options.install === "never") return new Promise(() => undefined);
    if (options.install === "rejects") return Promise.reject(new Error("no"));
    if (options.install === "resolvesNothing")
      return Promise.resolve(undefined);
    return Promise.resolve(options.install !== "resolvesFalse");
  };
  vi.stubGlobal(options.name ?? "webkitSpeechRecognition", ctor);
  return browser;
}
