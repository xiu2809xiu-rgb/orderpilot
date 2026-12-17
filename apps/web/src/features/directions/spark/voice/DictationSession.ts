import {
  transcriptOf,
  type SpeechRecognitionConstructor,
  type SpeechRecognitionLike,
} from "./speech";

/** Where the sound is turned into text: on this computer, or by the browser's own online service. */
export type DictationPlace = "device" | "service";

/** Invented limits, not the browsers': a person who stops talking is not left waiting on a silent microphone. */
export const IDLE_MS = 10_000;
export const TOTAL_MS = 60_000;
/** How long `end` is waited for after stop, abort or an error: some browsers never send it. */
export const END_MS = 3_000;

export interface SessionEvents {
  /** The microphone is open. */
  onListening: () => void;
  /** Everything heard so far in this utterance, interim parts included. */
  onHeard: (heard: string) => void;
  /** A browser error code, or "no-speech" and "time-limit" for the session's own timers. */
  onProblem: (code: string) => void;
  /** Once: the recogniser has ended, or the wait for it ran out. */
  onEnd: () => void;
}

/**
 * One press of the microphone: one new recogniser, one utterance. It is an
 * adapter over the browser's API (which differs between browsers in what it
 * sends and in what order), so the hook sees four calls and nothing else.
 * Once closed, by abort or by the end, nothing the recogniser says reaches
 * the caller: late words are dropped, not delivered.
 */
export class DictationSession {
  private readonly recognition: SpeechRecognitionLike;
  private closed = false;
  private listening = false;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private totalTimer: ReturnType<typeof setTimeout> | undefined;
  private endTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    recogniser: SpeechRecognitionConstructor,
    private readonly place: DictationPlace,
    /** The BCP 47 tag the recogniser listens for. */
    private readonly tag: string,
    private readonly events: SessionEvents,
  ) {
    this.recognition = new recogniser();
  }

  /** "failed" when the browser refuses to start, or will not keep the sound on this computer. */
  start(): "started" | "failed" {
    const recognition = this.recognition;
    recognition.lang = this.tag;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    if (this.place === "device") {
      // A browser without the setting has no such attribute. Assigning it would only add a plain
      // property that reads back true, while the sound still went to the browser's service.
      if (!("processLocally" in recognition)) return "failed";
      recognition.processLocally = true;
      const kept: unknown = Reflect.get(recognition, "processLocally");
      if (kept !== true) return "failed";
    }
    recognition.onstart = recognition.onaudiostart = () => {
      this.listen();
    };
    recognition.onspeechstart = () => {
      this.restartIdle();
    };
    recognition.onresult = (event) => {
      this.restartIdle();
      this.events.onHeard(transcriptOf(event));
    };
    recognition.onerror = (event) => {
      this.clearRunning();
      this.events.onProblem(event.error);
      this.waitForEnd();
    };
    recognition.onend = () => {
      this.finish();
    };
    try {
      recognition.start();
    } catch {
      // InvalidStateError: a recogniser that is already running.
      this.release();
      return "failed";
    }
    return "started";
  }

  /** Ends the listening and keeps what was heard: a final result may still follow. */
  stop(): void {
    if (this.closed) return;
    this.clearRunning();
    try {
      this.recognition.stop();
    } catch {
      // Already stopped: the end event, or the wait for it, finishes the job.
    }
    this.waitForEnd();
  }

  /** Drops everything, late words included, and says nothing more. */
  abort(): void {
    this.release();
  }

  private listen(): void {
    if (this.closed || this.listening) return;
    this.listening = true;
    this.restartIdle();
    this.totalTimer = setTimeout(() => {
      this.events.onProblem("time-limit");
      this.stop();
    }, TOTAL_MS);
    this.events.onListening();
  }

  private restartIdle(): void {
    if (this.closed) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.events.onProblem("no-speech");
      this.stop();
    }, IDLE_MS);
  }

  private clearRunning(): void {
    clearTimeout(this.idleTimer);
    clearTimeout(this.totalTimer);
  }

  private waitForEnd(): void {
    if (this.closed) return;
    clearTimeout(this.endTimer);
    this.endTimer = setTimeout(() => {
      this.finish();
    }, END_MS);
  }

  private finish(): void {
    if (this.closed) return;
    this.release();
    this.events.onEnd();
  }

  private release(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearRunning();
    clearTimeout(this.endTimer);
    const recognition = this.recognition;
    recognition.onstart = null;
    recognition.onaudiostart = null;
    recognition.onspeechstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    try {
      recognition.abort();
    } catch {
      // Nothing running to abort.
    }
  }
}
