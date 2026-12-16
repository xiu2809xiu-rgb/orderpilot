import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deviceAvailability,
  installDevicePack,
  INSTALL_MS,
  microphonePermission,
} from "./dictationDevice";
import { forgetChoice, keepChoice, readChoice } from "./dictationChoice";
import { installFakeSpeech } from "./speechTestKit";
import { speechConstructor, type SpeechRecognitionConstructor } from "./speech";
import { must } from "@/test/must";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "permissions");
});

const constructorOf = (): SpeechRecognitionConstructor =>
  must(speechConstructor());

describe("the device's speech files", () => {
  it("says unavailable for a browser with no such function, and for one whose check throws", async () => {
    installFakeSpeech();
    expect(await deviceAvailability(constructorOf())).toBe("unavailable");
    vi.unstubAllGlobals();
    installFakeSpeech({ available: "throws" });
    expect(await deviceAvailability(constructorOf())).toBe("unavailable");
  });

  it("asks for English on the computer", async () => {
    installFakeSpeech({ available: ["downloadable"] });
    expect(await deviceAvailability(constructorOf())).toBe("downloadable");
  });

  it("installs when the files are there afterwards, and not when they are not", async () => {
    installFakeSpeech({ available: ["available"] });
    expect(await installDevicePack(constructorOf())).toBe(true);
    vi.unstubAllGlobals();
    installFakeSpeech({ available: ["downloadable"] });
    expect(await installDevicePack(constructorOf())).toBe(false);
  });

  it("is false when the install is refused", async () => {
    installFakeSpeech({ available: ["available"], install: "rejects" });
    expect(await installDevicePack(constructorOf())).toBe(false);
  });

  it("gives up after thirty seconds of an install that never ends", async () => {
    vi.useFakeTimers();
    installFakeSpeech({ available: ["available"], install: "never" });
    const outcome = installDevicePack(constructorOf());
    await vi.advanceTimersByTimeAsync(INSTALL_MS - 1);
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toBe(false);
  });
});

describe("the microphone's permission", () => {
  beforeEach(() => {
    Reflect.deleteProperty(navigator, "permissions");
  });

  it("is unknown where the browser has no permissions API or does not know the name", async () => {
    expect(await microphonePermission()).toBe("unknown");
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: () => Promise.reject(new TypeError("name")) },
    });
    expect(await microphonePermission()).toBe("unknown");
  });

  it("passes on what the browser says", async () => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: () => Promise.resolve({ state: "prompt" }) },
    });
    expect(await microphonePermission()).toBe("prompt");
  });
});

describe("the kept choice", () => {
  it("is kept for one person and forgotten on request", () => {
    localStorage.clear();
    keepChoice("a", "service");
    expect(readChoice("a")).toBe("service");
    expect(readChoice("b")).toBeNull();
    forgetChoice("a");
    expect(readChoice("a")).toBeNull();
  });

  it("is nothing without a person, and for any word it does not know", () => {
    keepChoice(undefined, "service");
    expect(readChoice(undefined)).toBeNull();
    localStorage.setItem("op.spark.dictation.c", "later");
    expect(readChoice("c")).toBeNull();
  });
});
