import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DictationSession,
  END_MS,
  IDLE_MS,
  TOTAL_MS,
  type DictationPlace,
  type SessionEvents,
} from "./DictationSession";
import { must } from "@/test/must";
import { speechConstructor } from "./speech";
import { installFakeSpeech, type FakeBrowser } from "./speechTestKit";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Heard {
  listening: number;
  words: string[];
  problems: string[];
  ended: number;
}

function open(
  browser: FakeBrowser,
  place: DictationPlace = "service",
  tag = "en-US",
): { session: DictationSession; log: Heard; result: "started" | "failed" } {
  const log: Heard = { listening: 0, words: [], problems: [], ended: 0 };
  const events: SessionEvents = {
    onListening: () => (log.listening += 1),
    onHeard: (words) => log.words.push(words),
    onProblem: (code) => log.problems.push(code),
    onEnd: () => (log.ended += 1),
  };
  const Ctor = must(speechConstructor());
  const session = new DictationSession(Ctor, place, tag, events);
  const result = session.start();
  expect(browser.instances.length).toBeGreaterThan(0);
  return { session, log, result };
}

describe("a dictation session", () => {
  it("asks for one utterance with interim words, in en-US", () => {
    const browser = installFakeSpeech();
    open(browser);
    const recognition = browser.latest();
    expect(recognition).toMatchObject({
      lang: "en-US",
      continuous: false,
      interimResults: true,
    });
    expect(recognition.calls).toEqual(["start"]);
  });

  it.each([["en-US"], ["zh-CN"], ["ms-MY"], ["ta-IN"], ["hi-IN"]])(
    "listens for the tag it is given: %s",
    (tag) => {
      const browser = installFakeSpeech();
      open(browser, "service", tag);
      expect(browser.latest().lang).toBe(tag);
    },
  );

  it("reports the events in the order a browser sends them", () => {
    const browser = installFakeSpeech();
    const { log } = open(browser);
    const recognition = browser.latest();
    recognition.begin();
    recognition.speechStarts();
    recognition.hear(["how many", false]);
    recognition.hear(["how many monitors", true]);
    recognition.end();
    expect(log).toEqual({
      listening: 1,
      words: ["how many", "how many monitors"],
      problems: [],
      ended: 1,
    });
  });

  it("keeps the sound on this computer for the device, and fails where the browser ignores the setting", () => {
    const on = installFakeSpeech();
    expect(open(on, "device").result).toBe("started");
    expect(on.latest().processLocally).toBe(true);
    vi.unstubAllGlobals();
    const off = installFakeSpeech({ localMode: false });
    const { result } = open(off, "device");
    expect(result).toBe("failed");
    expect(off.latest().calls).toEqual([]);
  });

  it("does not set the mode for the service", () => {
    const browser = installFakeSpeech();
    open(browser, "service");
    // The browser keeps its own default, off: nothing asked for the computer.
    expect(browser.latest().processLocally).toBe(false);
  });

  it("fails, and does not throw, when the browser refuses to start", () => {
    const browser = installFakeSpeech({ startThrows: true });
    const { result, log } = open(browser);
    expect(result).toBe("failed");
    browser.latest().hear(["late", true]);
    expect(log.words).toEqual([]);
  });

  it("drops what the recogniser says after abort, and detaches from it", () => {
    const browser = installFakeSpeech();
    const { session, log } = open(browser);
    const recognition = browser.latest();
    recognition.begin();
    session.abort();
    recognition.hear(["late words", true]);
    recognition.fail("network");
    expect(log.words).toEqual([]);
    expect(log.problems).toEqual([]);
    expect(log.ended).toBe(0);
    expect(recognition.calls).toEqual(["start", "abort"]);
    expect(recognition.onresult).toBeNull();
  });

  it("keeps a final result that follows stop, then ends", () => {
    const browser = installFakeSpeech();
    const { session, log } = open(browser);
    const recognition = browser.latest();
    recognition.begin();
    session.stop();
    recognition.hear(["last words", true]);
    recognition.end();
    expect(recognition.calls.slice(0, 2)).toEqual(["start", "stop"]);
    expect(log.words).toEqual(["last words"]);
    expect(log.ended).toBe(1);
  });

  it("ends when the browser ends with no result at all", () => {
    const browser = installFakeSpeech();
    const { log } = open(browser);
    browser.latest().begin();
    browser.latest().end();
    expect(log).toMatchObject({ words: [], problems: [], ended: 1 });
  });

  it("tells an error and its end, once each", () => {
    const browser = installFakeSpeech();
    const { log } = open(browser);
    browser.latest().begin();
    browser.latest().fail("not-allowed");
    expect(log).toMatchObject({ problems: ["not-allowed"], ended: 1 });
    vi.advanceTimersByTime(END_MS * 2);
    expect(log.ended).toBe(1);
  });

  it("ends after three seconds when an error is never followed by end", () => {
    const browser = installFakeSpeech();
    const { log } = open(browser);
    browser.latest().begin();
    browser.latest().onerror?.({ error: "network" });
    expect(log).toMatchObject({ problems: ["network"], ended: 0 });
    vi.advanceTimersByTime(END_MS - 1);
    expect(log.ended).toBe(0);
    vi.advanceTimersByTime(1);
    expect(log.ended).toBe(1);
    expect(browser.latest().calls).toContain("abort");
  });

  it("ends after three seconds when stop is never followed by end, and drops what comes after", () => {
    const browser = installFakeSpeech();
    const { session, log } = open(browser);
    browser.latest().begin();
    session.stop();
    vi.advanceTimersByTime(END_MS);
    expect(log.ended).toBe(1);
    browser.latest().hear(["too late", true]);
    expect(log.words).toEqual([]);
  });

  describe("its limits", () => {
    it("gives up after ten seconds with no result and stops", () => {
      const browser = installFakeSpeech();
      const { log } = open(browser);
      browser.latest().begin();
      vi.advanceTimersByTime(IDLE_MS - 1);
      expect(log.problems).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(log.problems).toEqual(["no-speech"]);
      expect(browser.latest().calls).toContain("stop");
    });

    it("starts counting the ten seconds when the microphone opens, not at the press", () => {
      const browser = installFakeSpeech();
      const { log } = open(browser);
      vi.advanceTimersByTime(IDLE_MS * 3);
      expect(log.problems).toEqual([]);
    });

    it("starts the ten seconds again on the start of speech and on every result, interim or final", () => {
      const browser = installFakeSpeech();
      const { log } = open(browser);
      const recognition = browser.latest();
      recognition.begin();
      vi.advanceTimersByTime(IDLE_MS - 1);
      recognition.speechStarts();
      vi.advanceTimersByTime(IDLE_MS - 1);
      recognition.hear(["slowly", false]);
      vi.advanceTimersByTime(IDLE_MS - 1);
      recognition.hear(["slowly speaking", true]);
      vi.advanceTimersByTime(IDLE_MS - 1);
      expect(log.problems).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(log.problems).toEqual(["no-speech"]);
    });

    it("stops after sixty seconds in all, however much is said", () => {
      const browser = installFakeSpeech();
      const { log } = open(browser);
      const recognition = browser.latest();
      recognition.begin();
      // Eleven results five seconds apart: always talking, 55 seconds in.
      for (let n = 0; n < 11; n += 1) {
        vi.advanceTimersByTime(5000);
        recognition.hear([`words ${String(n)}`, false]);
      }
      vi.advanceTimersByTime(TOTAL_MS - 55_000 - 1);
      expect(log.problems).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(log.problems).toEqual(["time-limit"]);
      expect(recognition.calls).toContain("stop");
    });

    it("stops no timer from firing after an abort", () => {
      const browser = installFakeSpeech();
      const { session, log } = open(browser);
      browser.latest().begin();
      session.abort();
      vi.advanceTimersByTime(TOTAL_MS * 2);
      expect(log.problems).toEqual([]);
      expect(log.ended).toBe(0);
    });
  });
});
