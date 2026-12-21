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
    expect(await deviceAvailability(constructorOf(), "en-US")).toBe(
      "unavailable",
    );
    vi.unstubAllGlobals();
    installFakeSpeech({ available: "throws" });
    expect(await deviceAvailability(constructorOf(), "en-US")).toBe(
      "unavailable",
    );
  });

  it("asks for English on the computer", async () => {
    installFakeSpeech({ available: ["downloadable"] });
    expect(await deviceAvailability(constructorOf(), "en-US")).toBe(
      "downloadable",
    );
  });

  it("installs when the files are there afterwards, and not when they are not", async () => {
    installFakeSpeech({ available: ["available"] });
    expect(await installDevicePack(constructorOf(), "en-US")).toBe(true);
    vi.unstubAllGlobals();
    installFakeSpeech({ available: ["downloadable"] });
    expect(await installDevicePack(constructorOf(), "en-US")).toBe(false);
  });

  it("is false when the install is refused", async () => {
    installFakeSpeech({ available: ["available"], install: "rejects" });
    expect(await installDevicePack(constructorOf(), "en-US")).toBe(false);
  });

  it("gives up after thirty seconds of an install that never ends", async () => {
    vi.useFakeTimers();
    installFakeSpeech({ available: ["available"], install: "never" });
    const outcome = installDevicePack(constructorOf(), "en-US");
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

describe("the languages of the device's speech files", () => {
  it.each([["en-US"], ["zh-CN"], ["ms-MY"], ["ta-IN"], ["hi-IN"]])(
    "asks about exactly the tag it is given: %s",
    async (tag) => {
      const browser = installFakeSpeech({ available: ["available"] });
      await deviceAvailability(constructorOf(), tag);
      expect(browser.availableAsked).toEqual([
        { langs: [tag], processLocally: true },
      ]);
    },
  );

  it("installs the tag it is given, and says what each language answers", async () => {
    const browser = installFakeSpeech({
      availableFor: { "zh-CN": "available", "ta-IN": "unavailable" },
    });
    expect(await installDevicePack(constructorOf(), "zh-CN")).toBe(true);
    expect(browser.installs).toEqual([
      { langs: ["zh-CN"], processLocally: true },
    ]);
    expect(await deviceAvailability(constructorOf(), "ta-IN")).toBe(
      "unavailable",
    );
  });

  it("does not read what install resolves with: nothing, and then the files are there, is a success", async () => {
    installFakeSpeech({ available: ["available"], install: "resolvesNothing" });
    expect(await installDevicePack(constructorOf(), "hi-IN")).toBe(true);
  });

  it("does not trust a false from install when the files are there afterwards, nor a true when they are not", async () => {
    installFakeSpeech({ available: ["available"], install: "resolvesFalse" });
    expect(await installDevicePack(constructorOf(), "hi-IN")).toBe(true);
    vi.unstubAllGlobals();
    installFakeSpeech({ available: ["downloadable"], install: "resolves" });
    expect(await installDevicePack(constructorOf(), "hi-IN")).toBe(false);
  });
});

describe("the kept choice", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("is kept for one person and forgotten on request", () => {
    keepChoice("a", "service", "en");
    expect(readChoice("a", "en")).toBe("service");
    expect(readChoice("b", "en")).toBeNull();
    keepChoice("a", "device", "en");
    expect(readChoice("a", "en")).toBe("device");
    forgetChoice("a", "en");
    expect(readChoice("a", "en")).toBe("service");
  });

  it("keeps the set-up per language, and the speech service for the person", () => {
    keepChoice("a", "device", "zh");
    expect(readChoice("a", "zh")).toBe("device");
    expect(readChoice("a", "en")).toBeNull();
    expect(readChoice("a", "hi")).toBeNull();
    keepChoice("a", "service", "hi");
    expect(readChoice("a", "ms")).toBe("service");
    expect(readChoice("a", "zh")).toBe("device");
  });

  it("reads an older kept device choice for English only, and never rewrites it", () => {
    localStorage.setItem("op.spark.dictation.a", "device");
    expect(readChoice("a", "en")).toBe("device");
    expect(readChoice("a", "zh")).toBeNull();
    expect(localStorage.getItem("op.spark.dictation.a")).toBe("device");
  });

  it("keeps an older English device choice when the service is chosen after it", () => {
    localStorage.setItem("op.spark.dictation.a", "device");
    keepChoice("a", "service", "en");
    expect(readChoice("a", "en")).toBe("device");
    expect(readChoice("a", "zh")).toBe("service");
  });

  it("is nothing without a person, and for any word it does not know", () => {
    keepChoice(undefined, "service", "en");
    expect(readChoice(undefined, "en")).toBeNull();
    localStorage.setItem("op.spark.dictation.c", "later");
    expect(readChoice("c", "en")).toBeNull();
  });
});
