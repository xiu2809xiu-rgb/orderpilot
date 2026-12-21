import { act, render, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { HttpResponse, http } from "msw";
import { axeViolations } from "@/test/axe";
import { server } from "@/test/server";
import SparkPanel from "./SparkPanel";
import {
  loadSparkWords,
  openPanel,
  reduceMotion,
  serveSpark,
  signIn,
} from "./sparkTestKit";
import { installFakeSpeech, type FakeBrowser } from "./voice/speechTestKit";

beforeAll(loadSparkWords);

beforeEach(() => {
  reduceMotion();
  localStorage.clear();
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "permissions");
  Reflect.deleteProperty(document, "hidden");
});

const MIC = { name: /^Dictate your question/ };
const SUPPORT_ID = "00000000-0000-4000-8000-000000000004";
const BLOCKED =
  "The microphone is blocked for this site. Allow it in the browser's site settings, then try again.";
const SET_UP_FAILED = "Dictation could not be set up on this computer.";
const LISTENING_HERE =
  "Listening on this computer. Press the microphone or Escape to stop.";
const LISTENING_SERVICE =
  "Listening through the browser's speech service. Press the microphone or Escape to stop.";
const DONE =
  "Check the words, then press Enter to send. Press the microphone to add more.";

const tree = (open: boolean, onOpenChange = vi.fn()) => (
  <MemoryRouter initialEntries={["/directions/spectra/home"]}>
    <Routes>
      <Route
        path="/directions/:direction/:screen"
        element={<SparkPanel open={open} onOpenChange={onOpenChange} />}
      />
    </Routes>
  </MemoryRouter>
);

/** The panel open, with whatever the test put on the window beforehand. */
async function start(rule: boolean | "fail" = true, strict = false) {
  const calls = serveSpark({ dictation: rule });
  const onOpenChange = vi.fn();
  const user = userEvent.setup();
  const page = tree(true, onOpenChange);
  const view = render(strict ? <StrictMode>{page}</StrictMode> : page);
  const dialog = await openPanel();
  const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
  return { calls, onOpenChange, user, view, dialog, field };
}

/** Lets the rule's answer arrive, so that a button that is meant to be absent has had its chance to appear. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

type Started = Awaited<ReturnType<typeof start>>;

const mic = (dialog: HTMLElement) => within(dialog).getByRole("button", MIC);

/** Presses the microphone and waits for the nth recogniser. */
async function press(
  { user, dialog }: Pick<Started, "user" | "dialog">,
  browser: FakeBrowser,
  n = 1,
) {
  await user.click(mic(dialog));
  await waitFor(() => {
    expect(browser.instances).toHaveLength(n);
  });
}

/** The microphone opens, as the browser does once the person has allowed it. */
function listen(browser: FakeBrowser) {
  act(() => {
    browser.latest().begin();
  });
}
function hear(browser: FakeBrowser, ...parts: [string, boolean][]) {
  act(() => {
    browser.latest().hear(...parts);
  });
}
function finish(browser: FakeBrowser) {
  act(() => {
    browser.latest().end();
  });
}

/** Dictation running on the computer, with the microphone open. */
async function dictating(rule = true) {
  const browser = installFakeSpeech({ available: ["available"] });
  const view = await start(rule);
  await press(view, browser);
  listen(browser);
  return { browser, ...view };
}

describe("dictation: where it is offered", () => {
  it("has no button where the browser has no speech recognition, and typing works as before", async () => {
    const { user, dialog, field } = await start();
    await settle();
    expect(within(dialog).queryByRole("button", MIC)).toBeNull();
    await user.type(field, "typed{Enter}");
    await within(dialog).findByText("An answer.");
  });

  it("has no button on a page that is not a secure context", async () => {
    vi.stubGlobal("isSecureContext", false);
    installFakeSpeech({ available: ["available"] });
    const { dialog } = await start();
    await settle();
    expect(within(dialog).queryByRole("button", MIC)).toBeNull();
  });

  it("has no button where the browser cannot recognise on the computer and the server does not allow its service", async () => {
    installFakeSpeech();
    const { dialog } = await start(false);
    await settle();
    expect(within(dialog).queryByRole("button", MIC)).toBeNull();
  });

  it("counts a failed check of the rule as no, and a loaded yes as a button", async () => {
    installFakeSpeech();
    const failed = await start("fail");
    await settle();
    expect(within(failed.dialog).queryByRole("button", MIC)).toBeNull();
    failed.view.unmount();
    const allowed = await start(true);
    expect(
      await within(allowed.dialog).findByRole("button", MIC),
    ).toBeVisible();
  });

  it("has a button where the browser can recognise on the computer, whatever the server says", async () => {
    installFakeSpeech({ available: ["available"] });
    const { dialog } = await start(false);
    expect(await within(dialog).findByRole("button", MIC)).toBeVisible();
  });

  it("finds the standard name as well as the prefixed one", async () => {
    installFakeSpeech({ available: ["available"], name: "SpeechRecognition" });
    const { dialog } = await start();
    expect(await within(dialog).findByRole("button", MIC)).toBeVisible();
  });

  it("starts exactly one recogniser per press, also in StrictMode", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start(true, true);
    await press(view, browser);
    expect(browser.latest().calls).toEqual(["start"]);
  });
});

describe("dictation on the computer", () => {
  it("starts at once with no notice, keeps the sound here, and puts the words after what was typed", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { user, dialog, field } = view;
    await user.type(field, "Please tell me");
    await press(view, browser);
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    expect(browser.latest()).toMatchObject({
      processLocally: true,
      lang: "en-US",
      continuous: false,
      interimResults: true,
    });
    expect(mic(dialog)).toHaveAttribute("aria-pressed", "true");
    listen(browser);
    expect(within(dialog).getByText(LISTENING_HERE)).toBeVisible();
    hear(browser, ["how many", false]);
    expect(field).toHaveValue("Please tell me how many");
    // The person was on the microphone: the words are in the field, so focus goes there.
    expect(field).toHaveFocus();
    hear(browser, ["how many monitors", true]);
    expect(field).toHaveValue("Please tell me how many monitors");
    finish(browser);
    expect(within(dialog).getByText(DONE)).toBeVisible();
    expect(mic(dialog)).toHaveAttribute("aria-pressed", "false");
  });

  it("never sends: the words wait in the field until Enter, and then the question is the field's text", async () => {
    const { browser, user, dialog, field, calls } = await dictating();
    hear(browser, ["how many HP monitors do we have", true]);
    finish(browser);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.asked).toEqual([]);
    expect(field).toHaveValue("how many HP monitors do we have");
    await user.type(field, "{Enter}");
    await within(dialog).findByText("An answer.");
    expect(calls.asked.map((a) => a.question)).toEqual([
      "how many HP monitors do we have",
    ]);
  });

  it("starts on the computer when the server says no to the service, and keeps the sound here", async () => {
    const { browser, dialog } = await dictating(false);
    expect(browser.latest().processLocally).toBe(true);
    expect(within(dialog).getByText(LISTENING_HERE)).toBeVisible();
  });

  it("says nothing for a listening that ends with no result and no error", async () => {
    const { browser, dialog } = await dictating();
    finish(browser);
    expect(mic(dialog)).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).queryByText(DONE)).toBeNull();
    expect(within(dialog).queryByText(/No speech/)).toBeNull();
  });

  it("does not put the words being heard into its live region", async () => {
    const { browser, dialog } = await dictating();
    hear(browser, ["secret interim guess", false]);
    for (const region of within(dialog).getAllByRole("status")) {
      expect(region).not.toHaveTextContent("secret interim guess");
    }
  });

  it("fails honestly where the browser ignores the on-computer setting: nothing starts, and the service is not used", async () => {
    const browser = installFakeSpeech({
      available: ["available"],
      localMode: false,
    });
    const view = await start(false);
    await view.user.click(mic(view.dialog));
    await within(view.dialog).findByText(
      `${SET_UP_FAILED} Type your question instead.`,
    );
    expect(browser.latest().calls).toEqual([]);
    expect(within(view.dialog).queryByRole("button", MIC)).toBeNull();
  });
});

describe("the notice and the browser's speech service", () => {
  it("is shown on the first press with no on-computer option, and Not now starts nothing", async () => {
    const browser = installFakeSpeech();
    const { user, dialog } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    const notice = await within(dialog).findByRole("region", {
      name: "Before you dictate",
    });
    expect(notice).toHaveTextContent(
      "Do not speak real customer or bank details.",
    );
    expect(notice).toHaveTextContent(
      "Spark receives only the text, and only when you press Send.",
    );
    expect(notice).not.toHaveTextContent(
      "on this computer, so the sound stays here",
    );
    expect(
      within(notice).queryByRole("button", { name: "Set up on this computer" }),
    ).toBeNull();
    expect(within(notice).getAllByRole("button")[0]).toHaveFocus();
    await user.click(within(notice).getByRole("button", { name: "Not now" }));
    expect(browser.instances).toHaveLength(0);
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    expect(mic(dialog)).toHaveFocus();
    // Not now decides nothing, so the next press asks again.
    await user.click(mic(dialog));
    expect(await within(dialog).findByText("Before you dictate")).toBeVisible();
  });

  it("starts the service once with en-US, keeps the choice for this person, and shows no second notice", async () => {
    const browser = installFakeSpeech();
    const view = await start(true);
    const { user, dialog } = view;
    await user.click(await within(dialog).findByRole("button", MIC));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Use the speech service",
      }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    expect(browser.latest()).toMatchObject({ lang: "en-US" });
    // The browser keeps its own default, off: nothing asked for the computer.
    expect(browser.latest().processLocally).toBe(false);
    listen(browser);
    expect(within(dialog).getByText(LISTENING_SERVICE)).toBeVisible();
    expect(localStorage.getItem(`op.spark.dictation.${SUPPORT_ID}`)).toBe(
      "service",
    );
    hear(browser, ["first", true]);
    finish(browser);
    await press(view, browser, 2);
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
  });

  it("shows another person the notice again, because the choice is kept for one person", async () => {
    installFakeSpeech();
    localStorage.setItem(`op.spark.dictation.${SUPPORT_ID}`, "service");
    signIn("FINANCE");
    const { user, dialog } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    expect(await within(dialog).findByText("Before you dictate")).toBeVisible();
  });

  it("asks the rule again at the click, and starts nothing when it now says no", async () => {
    const browser = installFakeSpeech();
    const { user, dialog } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    await within(dialog).findByText("Before you dictate");
    server.use(
      http.get("*/api/v1/spark/dictation", () =>
        HttpResponse.json({ data: { browserService: false } }),
      ),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Use the speech service" }),
    );
    await waitFor(() => {
      expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    });
    expect(browser.instances).toHaveLength(0);
    expect(localStorage.getItem(`op.spark.dictation.${SUPPORT_ID}`)).toBeNull();
  });

  it("keeps focus in the field when a question is sent while the notice is open", async () => {
    installFakeSpeech();
    const { user, dialog, field } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    await within(dialog).findByText("Before you dictate");
    await user.type(field, "how many monitors{Enter}");
    await within(dialog).findByText("An answer.");
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    expect(field).toHaveFocus();
  });

  it("takes the check-the-words message away once the person edits the words", async () => {
    const { browser, user, dialog, field } = await dictating();
    hear(browser, ["how many monitors", true]);
    finish(browser);
    expect(within(dialog).getByText(DONE)).toBeVisible();
    await user.type(field, "?");
    expect(within(dialog).queryByText(DONE)).toBeNull();
  });

  it("treats Escape in the notice as Not now, and does not close Spark", async () => {
    installFakeSpeech();
    const { user, dialog, onOpenChange } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    await within(dialog).findByText("Before you dictate");
    await user.keyboard("{Escape}");
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("offers only the computer when the server says no to the service, even if the service was chosen before", async () => {
    installFakeSpeech({ available: ["downloadable"] });
    localStorage.setItem(`op.spark.dictation.${SUPPORT_ID}`, "service");
    const { user, dialog } = await start(false);
    await user.click(mic(dialog));
    const notice = await within(dialog).findByRole("region", {
      name: "Before you dictate",
    });
    expect(
      within(notice).getByRole("button", { name: "Set up on this computer" }),
    ).toBeVisible();
    expect(
      within(notice).queryByRole("button", { name: "Use the speech service" }),
    ).toBeNull();
    expect(notice).not.toHaveTextContent("Do not speak real customer");
  });

  it("sets up the computer from the click, then starts there, and the next press needs no notice", async () => {
    const browser = installFakeSpeech({
      available: ["downloadable", "available"],
    });
    const view = await start(false);
    const { user, dialog } = view;
    await user.click(mic(dialog));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Set up on this computer",
      }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    expect(browser.installs).toEqual([
      { langs: ["en-US"], processLocally: true },
    ]);
    expect(browser.latest().processLocally).toBe(true);
    expect(localStorage.getItem(`op.spark.dictation.${SUPPORT_ID}.en`)).toBe(
      "device",
    );
    listen(browser);
    finish(browser);
    await press(view, browser, 2);
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
  });

  it("says so, once, when the set-up fails and the service is not allowed, and leaves the button out", async () => {
    const browser = installFakeSpeech({
      available: ["downloadable"],
      install: "rejects",
    });
    const { user, dialog, field } = await start(false);
    await user.click(mic(dialog));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Set up on this computer",
      }),
    );
    await within(dialog).findByText(
      `${SET_UP_FAILED} Type your question instead.`,
    );
    expect(browser.instances).toHaveLength(0);
    expect(within(dialog).queryByRole("button", MIC)).toBeNull();
    expect(field).toHaveFocus();
  });

  it("offers the service after a failed set-up, and never tries the set-up a second time", async () => {
    const browser = installFakeSpeech({
      available: ["downloadable"],
      install: "rejects",
    });
    const view = await start(true);
    const { user, dialog } = view;
    await user.click(mic(dialog));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Set up on this computer",
      }),
    );
    const notice = await within(dialog).findByRole("region", {
      name: "Before you dictate",
    });
    expect(within(dialog).getByText(SET_UP_FAILED)).toBeVisible();
    expect(
      within(notice).queryByRole("button", { name: "Set up on this computer" }),
    ).toBeNull();
    await user.click(
      within(notice).getByRole("button", { name: "Use the speech service" }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    expect(browser.installs).toHaveLength(1);
    // The browser keeps its own default, off: nothing asked for the computer.
    expect(browser.latest().processLocally).toBe(false);
  });
});

describe("the microphone's permission", () => {
  it("says at once that the microphone is blocked when the browser already says so, with no notice and no recogniser", async () => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: () => Promise.resolve({ state: "denied" }) },
    });
    const browser = installFakeSpeech();
    const { user, dialog } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    expect(await within(dialog).findByText(BLOCKED)).toBeVisible();
    expect(within(dialog).queryByText("Before you dictate")).toBeNull();
    expect(browser.instances).toHaveLength(0);
    // The button stays: it is the retry once the person has allowed the microphone.
    expect(mic(dialog)).toBeVisible();
  });

  it("goes on where the browser cannot answer the question", async () => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: () => Promise.reject(new TypeError("unknown name")) },
    });
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await press(view, browser);
  });
});

describe("each problem has its own words", () => {
  it.each([
    ["not-allowed", BLOCKED],
    ["audio-capture", "No microphone was found, or another app is using it."],
    ["no-speech", "No speech was heard. Press the microphone to try again."],
    [
      "network",
      "The speech service could not be reached. Try again, or type your question.",
    ],
    [
      "bad-grammar",
      "Dictation stopped unexpectedly. Try again, or type your question.",
    ],
  ])("tells %s", async (code, words) => {
    const { browser, dialog } = await dictating();
    act(() => {
      browser.latest().fail(code);
    });
    expect(within(dialog).getByText(words)).toBeVisible();
    expect(mic(dialog)).toHaveAttribute("aria-pressed", "false");
  });

  it("says nothing for aborted, which is the person's own doing", async () => {
    const { browser, dialog } = await dictating();
    act(() => {
      browser.latest().fail("aborted");
    });
    expect(dialog).not.toHaveTextContent(
      /Listening|blocked|No speech|unexpectedly|Check the words/,
    );
  });

  it("tells a quiet end as no speech only when no words came", async () => {
    const { browser, dialog } = await dictating();
    hear(browser, ["some words", false]);
    act(() => {
      browser.latest().fail("no-speech");
    });
    expect(within(dialog).queryByText(/No speech was heard/)).toBeNull();
    expect(within(dialog).getByText(DONE)).toBeVisible();
  });

  it("removes the button, says so and moves focus to the field when the service is not allowed on this browser", async () => {
    const browser = installFakeSpeech();
    const { user, dialog, field } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Use the speech service",
      }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    listen(browser);
    act(() => {
      browser.latest().fail("service-not-allowed");
    });
    expect(
      within(dialog).getByText(
        "This browser cannot turn speech into text here. Type your question instead.",
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole("button", MIC)).toBeNull();
    expect(field).toHaveFocus();
  });

  it("treats a missing language pack on the computer as a set-up failure", async () => {
    const { browser, dialog } = await dictating(false);
    act(() => {
      browser.latest().fail("service-not-allowed");
    });
    expect(
      within(dialog).getByText(`${SET_UP_FAILED} Type your question instead.`),
    ).toBeVisible();
  });

  it("has no notice and a clear message when nothing can be offered", async () => {
    installFakeSpeech({ available: ["unavailable"] });
    const { user, dialog } = await start(false);
    await user.click(mic(dialog));
    expect(
      await within(dialog).findByText(
        "This browser cannot turn speech into text here. Type your question instead.",
      ),
    ).toBeVisible();
  });
});

describe("ending dictation", () => {
  it("stops on a second press, keeps the words and a late final result, and leaves the panel open", async () => {
    const { browser, user, dialog, field, onOpenChange } = await dictating();
    hear(browser, ["how many", false]);
    await user.click(mic(dialog));
    expect(browser.latest().calls).toEqual(["start", "stop"]);
    hear(browser, ["how many monitors", true]);
    finish(browser);
    expect(field).toHaveValue("how many monitors");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("stops on Escape without closing Spark, and the next Escape closes it", async () => {
    const { browser, user, dialog, field, onOpenChange } = await dictating();
    hear(browser, ["how many", false]);
    await user.keyboard("{Escape}");
    expect(browser.latest().calls).toEqual(["start", "stop"]);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(field).toHaveValue("how many");
    finish(browser);
    expect(within(dialog).getByText(DONE)).toBeVisible();
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the person's own typing: it ends dictation and a late result is dropped", async () => {
    const { browser, user, field } = await dictating();
    hear(browser, ["how many", false]);
    await user.type(field, " HP");
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    hear(browser, ["how many monitors do we have", true]);
    expect(field).toHaveValue("how many HP");
  });

  it("aborts on send, drops the late words, and sends what the field held", async () => {
    const { browser, user, dialog, field, calls } = await dictating();
    hear(browser, ["how many monitors", false]);
    await user.type(field, "{Enter}");
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    hear(browser, ["and more", true]);
    await within(dialog).findByText("An answer.");
    expect(field).toHaveValue("");
    expect(calls.asked.map((a) => a.question)).toEqual(["how many monitors"]);
  });

  it("aborts on a new conversation", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { user, dialog, field } = view;
    await user.type(field, "first{Enter}");
    await within(dialog).findByText("An answer.");
    await press(view, browser);
    listen(browser);
    hear(browser, ["half a question", false]);
    await user.click(
      within(dialog).getByRole("button", { name: "New conversation" }),
    );
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    hear(browser, ["late", true]);
    expect(field).toHaveValue("");
  });

  it("aborts when the panel is closed from outside, and the words kept stay in the draft", async () => {
    const { browser, view } = await dictating();
    hear(browser, ["a half question", false]);
    view.rerender(tree(false));
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    hear(browser, ["late", true]);
    view.rerender(tree(true));
    const field = within(await openPanel()).getByRole("textbox", {
      name: "Ask Spark",
    });
    expect(field).toHaveValue("a half question");
  });

  it("aborts when its close button is pressed", async () => {
    const { browser, user, dialog, onOpenChange } = await dictating();
    await user.click(
      within(dialog).getByRole("button", { name: "Close Spark" }),
    );
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("aborts on unmount and drops what comes after", async () => {
    const { browser, view } = await dictating();
    view.unmount();
    expect(browser.latest().calls).toEqual(["start", "abort"]);
    expect(() => {
      browser.latest().hear(["late", true]);
    }).not.toThrow();
  });

  it("stops when the page is hidden and keeps the words", async () => {
    const { browser, field } = await dictating();
    hear(browser, ["a question", false]);
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(browser.latest().calls).toEqual(["start", "stop"]);
    finish(browser);
    expect(field).toHaveValue("a question");
  });

  it("stops at 2,000 characters, never cuts what was typed, and says why", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { user, dialog, field } = view;
    await user.click(field);
    await user.paste("x".repeat(1995));
    await press(view, browser);
    listen(browser);
    hear(browser, ["abcdefghij", false]);
    expect((field as HTMLTextAreaElement).value).toBe(
      `${"x".repeat(1995)} abcd`,
    );
    expect(
      within(dialog).getByText(
        "Dictation stopped: a question holds up to 2,000 characters.",
      ),
    ).toBeVisible();
    expect(browser.latest().calls).toContain("stop");
  });
});

describe("dictation has no accessibility violations", () => {
  it("with the button, with the notice, while listening and after a problem", async () => {
    const browser = installFakeSpeech();
    const view = await start(true);
    const { user, dialog } = view;
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(await within(dialog).findByRole("button", MIC));
    await within(dialog).findByText("Before you dictate");
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Use the speech service" }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    listen(browser);
    expect(await axeViolations(dialog)).toEqual([]);
    act(() => {
      browser.latest().fail("network");
    });
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it("with the words checked after listening", async () => {
    const { browser, dialog } = await dictating();
    hear(browser, ["how many monitors", true]);
    finish(browser);
    expect(within(dialog).getByText(DONE)).toBeVisible();
    expect(await axeViolations(dialog)).toEqual([]);
  });
});
