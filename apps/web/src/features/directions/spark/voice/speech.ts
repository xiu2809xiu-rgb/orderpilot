/**
 * The browser's speech recognition, as far as dictation uses it. TypeScript's
 * DOM library has no type for it (the API is not yet standard), so the parts
 * we touch are declared here, and nothing is added to `Window`: the
 * constructor is looked up by name and checked at run time.
 */

/** The language asked for. en-US is the one every browser's documentation names; others are untested. */
export const DICTATION_LANG = "en-US";

interface HeardAlternative {
  readonly transcript: string;
}
export interface HeardResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: HeardAlternative | undefined;
}
export interface ResultEventLike {
  readonly results: {
    readonly length: number;
    readonly [index: number]: HeardResult | undefined;
  };
}
export interface ErrorEventLike {
  readonly error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  /** Set before start(): true keeps the sound on this computer. Absent where the browser has no such mode. */
  processLocally?: boolean;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((event: ResultEventLike) => void) | null;
  onerror: ((event: ErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type Availability =
  "available" | "downloadable" | "downloading" | "unavailable";

interface OnDeviceOptions {
  langs: string[];
  processLocally: boolean;
}

export interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionLike;
  /** Only where the browser can recognise on the device; its absence is a fact the code uses. */
  available?: (options: OnDeviceOptions) => Promise<unknown>;
  /** What it resolves with differs between browsers, so it is never read. */
  install?: (options: OnDeviceOptions) => Promise<unknown>;
}

function isConstructor(value: unknown): value is SpeechRecognitionConstructor {
  return typeof value === "function";
}

/** The browser's recogniser, standard name first, or null where there is none. */
export function speechConstructor(
  scope: object = window,
): SpeechRecognitionConstructor | null {
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
    const found: unknown = Reflect.get(scope, name);
    if (isConstructor(found)) return found;
  }
  return null;
}

/** What `available()` said, narrowed: anything else counts as unavailable. */
export function availabilityOf(answer: unknown): Availability {
  return answer === "available" ||
    answer === "downloadable" ||
    answer === "downloading"
    ? answer
    : "unavailable";
}

/** Each way dictation can fail, as the person is told it. */
export type DictationProblem =
  | "blocked"
  | "noMicrophone"
  | "noSpeech"
  | "network"
  | "unsupported"
  | "deviceSetup"
  | "deviceSetupEnd"
  | "timeLimit"
  | "textLimit"
  | "unexpected";

/** The words for an error code of the browser. `aborted` is the person's own doing: no words. */
export function problemOf(code: string): DictationProblem | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
      return "blocked";
    case "audio-capture":
      return "noMicrophone";
    case "no-speech":
      return "noSpeech";
    case "network":
      return "network";
    case "service-not-allowed":
    case "language-not-supported":
      return "unsupported";
    default:
      return "unexpected";
  }
}

/** Everything heard so far in one utterance, interim parts included. */
export function transcriptOf(event: ResultEventLike): string {
  return Array.from(event.results)
    .map((result) => result?.[0]?.transcript ?? "")
    .join("")
    .trim();
}

/**
 * What was typed with what was heard after it, one space between, cut at the
 * limit. `cut` says the words did not all fit.
 */
export function appendHeard(
  base: string,
  heard: string,
  max: number,
): { text: string; cut: boolean } {
  const words = heard.trim();
  if (words === "") return { text: base, cut: false };
  // What is already typed is never cut to make room for what was said.
  if (base.length >= max) return { text: base, cut: true };
  const gap = base === "" || /\s$/.test(base) ? "" : " ";
  const joined = `${base}${gap}${words}`;
  return joined.length > max
    ? { text: joined.slice(0, max), cut: true }
    : { text: joined, cut: false };
}
