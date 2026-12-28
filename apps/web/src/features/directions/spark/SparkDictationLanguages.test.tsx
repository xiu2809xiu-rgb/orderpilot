import { act, render, screen, waitFor, within } from "@testing-library/react";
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
import { choose } from "@/test/choose";
import { must } from "@/test/must";
import { server } from "@/test/server";
import SparkPanel from "./SparkPanel";
import {
  loadSparkWords,
  openPanel,
  reduceMotion,
  serveSpark,
  signIn,
} from "./sparkTestKit";
import { keepChoice } from "./voice/dictationChoice";
import { speechConstructor } from "./voice/speech";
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
const PICKER = { name: "Dictation language" };
/** Each language as the menu says it, in its own script. */
const SAID = {
  en: "English",
  zh: "中文",
  ms: "Bahasa Melayu",
  ta: "தமிழ்",
  hi: "हिन्दी",
} as const;

const tree = (open: boolean) => (
  <MemoryRouter initialEntries={["/directions/spectra/home"]}>
    <Routes>
      <Route
        path="/directions/:direction/:screen"
        element={<SparkPanel open={open} onOpenChange={vi.fn()} />}
      />
    </Routes>
  </MemoryRouter>
);

async function start(rule: boolean | "fail" = true, strict = false) {
  const calls = serveSpark({ dictation: rule });
  const user = userEvent.setup();
  const page = tree(true);
  const view = render(strict ? <StrictMode>{page}</StrictMode> : page);
  const dialog = await openPanel();
  const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
  return { calls, user, view, dialog, field };
}
type Started = Awaited<ReturnType<typeof start>>;

const mic = (dialog: HTMLElement) => within(dialog).getByRole("button", MIC);
const picker = (dialog: HTMLElement) =>
  within(dialog).getByRole("combobox", PICKER);
const speak = (
  { user, dialog }: Pick<Started, "user" | "dialog">,
  language: keyof typeof SAID,
) => choose(user, picker(dialog), SAID[language]);
/** Lets what the panel asks at once, and the rule's answer, arrive. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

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

describe("dictation languages: the choice", () => {
  it("offers the five, each option in its own script and with its own lang", async () => {
    installFakeSpeech({ available: ["available"] });
    const { dialog, user } = await start();
    await within(dialog).findByRole("button", MIC);
    expect(picker(dialog)).toHaveTextContent(/^English$/);
    await user.click(picker(dialog));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => [o.textContent, o.getAttribute("lang")])).toEqual(
      [
        ["English", "en-US"],
        ["中文", "zh-CN"],
        ["Bahasa Melayu", "ms-MY"],
        ["தமிழ்", "ta-IN"],
        ["हिन्दी", "hi-IN"],
      ],
    );
    // The closed field says the language in its own script too.
    await user.click(screen.getByRole("option", { name: SAID.ta }));
    expect(within(picker(dialog)).getByText(SAID.ta)).toHaveAttribute(
      "lang",
      "ta-IN",
    );
  });

  it("stands right before the microphone, and both before Send, in the box of the question", async () => {
    installFakeSpeech({ available: ["available"] });
    const { dialog, field } = await start();
    await within(dialog).findByRole("button", MIC);
    const bar = must(field.closest<HTMLElement>(".kit-prompt-bar"));
    const controls = [
      ...bar.querySelectorAll("textarea, button, [role=combobox]"),
    ];
    expect(controls).toEqual([
      field,
      picker(dialog),
      mic(dialog),
      within(dialog).getByRole("button", { name: "Send question" }),
    ]);
    // Its name is for a screen reader: what it is about stands beside it.
    expect(within(dialog).queryByText("Dictation language")).toBeNull();
  });

  it.each([
    ["en", "en-US"],
    ["zh", "zh-CN"],
    ["ms", "ms-MY"],
    ["ta", "ta-IN"],
    ["hi", "hi-IN"],
  ] as const)(
    "listens for %s as %s, and asked the browser about that tag",
    async (id, tag) => {
      const browser = installFakeSpeech({ available: ["available"] });
      const view = await start();
      await within(view.dialog).findByRole("button", MIC);
      await speak(view, id);
      await press(view, browser);
      expect(browser.latest().lang).toBe(tag);
      expect(browser.availableTags()).toContain(tag);
    },
  );

  it("is kept for one person, and another person starts in English", async () => {
    installFakeSpeech({ available: ["available"] });
    const first = await start();
    await within(first.dialog).findByRole("button", MIC);
    await speak(first, "ta");
    expect(localStorage.getItem(`op.spark.dictationLang.${SUPPORT_ID}`)).toBe(
      "ta",
    );
    first.view.unmount();
    const again = await start();
    expect(
      await within(again.dialog).findByRole("combobox", PICKER),
    ).toHaveTextContent(SAID.ta);
    again.view.unmount();
    signIn("FINANCE");
    const other = await start();
    expect(
      await within(other.dialog).findByRole("combobox", PICKER),
    ).toHaveTextContent(SAID.en);
  });

  it("names the language in the microphone's name and says the change in the status region", async () => {
    installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { dialog } = view;
    await within(dialog).findByRole("button", MIC);
    await speak(view, "zh");
    expect(
      within(dialog).getByRole("button", {
        name: "Dictate your question in Chinese (Mandarin, Simplified)",
      }),
    ).toBeVisible();
    // Said and not shown: the field beside the microphone shows it.
    const said = within(dialog).getByText(
      "Dictation language: Chinese (Mandarin, Simplified).",
    );
    expect(said).toHaveRole("status");
    expect(said).toHaveClass("sr-only");
  });

  it("shows what the microphone is doing over the question, not between it and the foot", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { dialog } = view;
    // With nothing to say, neither its line nor the answers' takes any room there.
    const silent = within(dialog)
      .getAllByRole("status")
      .filter((line) => line.textContent === "");
    expect(silent).toHaveLength(2);
    for (const line of silent) expect(line).toHaveClass("sr-only");
    await press(view, browser);
    act(() => {
      browser.latest().begin();
    });
    const listening = within(dialog).getByText(/^Listening on this computer/);
    expect(listening).not.toHaveClass("sr-only");
    const question = within(dialog).getByRole("textbox", { name: "Ask Spark" });
    expect(
      listening.compareDocumentPosition(question) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is locked while setting up, and a press on it then opens nothing", async () => {
    const browser = installFakeSpeech({
      available: ["downloadable"],
      install: "never",
    });
    const view = await start();
    const { user, dialog } = view;
    await user.click(await within(dialog).findByRole("button", MIC));
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Set up on this computer",
      }),
    );
    await within(dialog).findByText("Setting up dictation on this computer.");
    expect(picker(dialog)).toBeDisabled();
    await user.click(picker(dialog));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(picker(dialog)).toHaveTextContent(SAID.en);
    expect(browser.availableTags()).not.toContain("zh-CN");
    expect(
      localStorage.getItem(`op.spark.dictationLang.${SUPPORT_ID}`),
    ).toBeNull();
  });

  it("starts nothing for the old language when the picker changes during the press's own checks", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    let answer: (state: { state: string }) => void = () => undefined;
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: {
        query: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
    });
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await view.user.click(mic(view.dialog));
    await speak(view, "zh");
    await act(async () => {
      answer({ state: "granted" });
      await new Promise<void>((resolve) => setTimeout(resolve, 60));
    });
    expect(picker(view.dialog)).toHaveTextContent(SAID.zh);
    expect(browser.instances.map((made) => made.lang)).not.toContain("en-US");
    expect(browser.instances).toHaveLength(0);
  });

  it("is locked while listening", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await press(view, browser);
    act(() => {
      browser.latest().begin();
    });
    expect(picker(view.dialog)).toBeDisabled();
  });

  it("passes axe with the picker", async () => {
    installFakeSpeech({ available: ["available"] });
    const { dialog } = await start();
    await within(dialog).findByRole("button", MIC);
    expect(await axeViolations(dialog)).toEqual([]);
  });
});

describe("dictation languages: what the browser can do", () => {
  it("starts on the computer for a language the browser has, and never asks the rule", async () => {
    const browser = installFakeSpeech({
      availableFor: { "zh-CN": "available" },
    });
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await speak(view, "zh");
    await settle();
    const before = view.calls.rule;
    await press(view, browser);
    expect(browser.latest().processLocally).toBe(true);
    expect(view.calls.rule).toBe(before);
  });

  it("offers the speech service for a language the computer cannot do, when the rule allows", async () => {
    installFakeSpeech({
      availableFor: { "ms-MY": "unavailable" },
      available: ["available"],
    });
    const view = await start(true);
    const { user, dialog } = view;
    await within(dialog).findByRole("button", MIC);
    await speak(view, "ms");
    await user.click(mic(dialog));
    const notice = await within(dialog).findByRole("region", {
      name: "Before you dictate",
    });
    expect(
      within(notice).getByRole("button", { name: "Use the speech service" }),
    ).toBeVisible();
    expect(
      within(notice).queryByRole("button", { name: "Set up on this computer" }),
    ).toBeNull();
  });

  it("says plainly that the browser does not offer the language when the rule says no, and English still works", async () => {
    const browser = installFakeSpeech({
      availableFor: { "ta-IN": "unavailable", "en-US": "available" },
    });
    const view = await start(false);
    const { user, dialog } = view;
    await within(dialog).findByRole("button", MIC);
    await speak(view, "ta");
    await user.click(mic(dialog));
    await within(dialog).findByText(
      "This browser does not offer dictation in Tamil. Pick English, or type your question.",
    );
    expect(mic(dialog)).toBeVisible();
    expect(picker(dialog)).toBeEnabled();
    await speak(view, "en");
    await press(view, browser);
    expect(browser.latest().lang).toBe("en-US");
  });

  it("clears what it knew and says so when the service refuses the language in the middle of a session", async () => {
    const browser = installFakeSpeech({ available: ["unavailable"] });
    localStorage.setItem(`op.spark.dictation.${SUPPORT_ID}`, "service");
    const view = await start(true);
    const { dialog } = view;
    await within(dialog).findByRole("button", MIC);
    await speak(view, "hi");
    await press(view, browser);
    act(() => {
      browser.latest().begin();
      browser.latest().fail("language-not-supported");
    });
    await within(dialog).findByText(
      "This browser does not offer dictation in Hindi. Pick English, or type your question.",
    );
    expect(picker(dialog)).toBeEnabled();
    expect(mic(dialog)).toBeVisible();
  });

  it("names the language in the notice that offers the speech files", async () => {
    installFakeSpeech({ availableFor: { "ta-IN": "downloadable" } });
    const view = await start(false);
    const { user, dialog } = view;
    await within(dialog).findByRole("button", MIC);
    await speak(view, "ta");
    await user.click(mic(dialog));
    expect(
      await within(dialog).findByText(/downloads its Tamil speech files once/),
    ).toBeVisible();
  });

  it("keeps the set-up per language: Hindi set up does not make Tamil set up", async () => {
    const browser = installFakeSpeech({
      availableFor: { "hi-IN": "available", "ta-IN": "downloadable" },
    });
    localStorage.setItem(`op.spark.dictation.${SUPPORT_ID}.hi`, "device");
    const view = await start(false);
    await within(view.dialog).findByRole("button", MIC);
    await speak(view, "ta");
    await view.user.click(mic(view.dialog));
    await within(view.dialog).findByText("Before you dictate");
    expect(browser.instances).toHaveLength(0);
  });
});

/** A person who has dictated in this browser before: the panel then asks the browser when it opens. */
const hasDictatedBefore = () => {
  keepChoice(SUPPORT_ID, "device", "en");
};

describe("dictation languages: the pre-check", () => {
  it("asks the browser nothing when the panel opens for a person who has never dictated here, and asks once at the first press", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await settle();
    expect(browser.availableAsked).toHaveLength(0);
    await press(view, browser);
    expect(browser.availableAsked).toHaveLength(1);
  });

  it("asks the browser once when the panel opens for a person with a kept choice", async () => {
    keepChoice(SUPPORT_ID, "service", "en");
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await settle();
    expect(browser.availableAsked).toHaveLength(1);
  });

  it("asks the browser once when the panel opens, also in StrictMode, and a press does not ask again", async () => {
    hasDictatedBefore();
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start(true, true);
    await within(view.dialog).findByRole("button", MIC);
    await settle();
    expect(browser.availableAsked).toHaveLength(1);
    await press(view, browser);
    expect(browser.availableAsked).toHaveLength(1);
  });

  it("asks once more for each language chosen, once", async () => {
    hasDictatedBefore();
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await speak(view, "zh");
    await speak(view, "en");
    await settle();
    expect(browser.availableTags()).toEqual(["en-US", "zh-CN"]);
  });

  it("makes a fast press wait for the check in flight, with no second call", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const ctor = must(speechConstructor());
    let release: (answer: unknown) => void = () => undefined;
    let asked = 0;
    ctor.available = () => {
      asked += 1;
      return new Promise((resolve) => {
        release = resolve;
      });
    };
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await view.user.click(mic(view.dialog));
    await settle();
    expect(browser.instances).toHaveLength(0);
    act(() => {
      release("available");
    });
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    expect(asked).toBe(1);
  });

  it("leaves the slow path working when the check at opening fails", async () => {
    hasDictatedBefore();
    const browser = installFakeSpeech({ available: ["available"] });
    const ctor = must(speechConstructor());
    let asked = 0;
    ctor.available = () => {
      asked += 1;
      return asked === 1
        ? Promise.reject(new Error("not now"))
        : Promise.resolve("available");
    };
    const view = await start();
    await within(view.dialog).findByRole("button", MIC);
    await settle();
    await press(view, browser);
    expect(asked).toBe(2);
    expect(browser.latest().processLocally).toBe(true);
  });

  it("asks again after a session error, and after the tab is shown again", async () => {
    hasDictatedBefore();
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    await press(view, browser);
    act(() => {
      browser.latest().begin();
      browser.latest().fail("network");
    });
    await press(view, browser, 2);
    expect(browser.availableAsked).toHaveLength(2);
    act(() => {
      browser.latest().begin();
      browser.latest().end();
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    expect(browser.availableAsked).toHaveLength(3);
  });

  it("does not offer the device again after a set-up, with no second ask of the browser", async () => {
    const browser = installFakeSpeech({
      available: ["downloadable", "available"],
    });
    const view = await start(false);
    await view.user.click(await within(view.dialog).findByRole("button", MIC));
    await view.user.click(
      await within(view.dialog).findByRole("button", {
        name: "Set up on this computer",
      }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    const asks = browser.availableAsked.length;
    act(() => {
      browser.latest().begin();
      browser.latest().end();
    });
    await press(view, browser, 2);
    expect(view.dialog).not.toHaveTextContent("Before you dictate");
    expect(browser.availableAsked).toHaveLength(asks);
  });
});

describe("dictation languages: the rule", () => {
  it("is asked on the speech service press from a kept choice, and a yes from before is not acted on", async () => {
    const browser = installFakeSpeech({ available: ["unavailable"] });
    localStorage.setItem(`op.spark.dictation.${SUPPORT_ID}`, "service");
    const { user, dialog } = await start(true);
    await within(dialog).findByRole("button", MIC);
    server.use(
      http.get("*/api/v1/spark/dictation", () =>
        HttpResponse.json({ data: { browserService: false } }),
      ),
    );
    await user.click(mic(dialog));
    await within(dialog).findByText(/cannot turn speech into text here/);
    expect(browser.instances).toHaveLength(0);
  });

  it("is asked on the notice's choice too", async () => {
    const browser = installFakeSpeech({ available: ["unavailable"] });
    const { user, dialog, calls } = await start(true);
    await user.click(await within(dialog).findByRole("button", MIC));
    await within(dialog).findByText("Before you dictate");
    const before = calls.rule;
    await user.click(
      within(dialog).getByRole("button", { name: "Use the speech service" }),
    );
    await waitFor(() => {
      expect(browser.instances).toHaveLength(1);
    });
    expect(calls.rule).toBe(before + 1);
  });
});

describe("dictation languages: what is said reaches Spark whole", () => {
  it("sends a Chinese and a Hindi question, dictated, as they are", async () => {
    const browser = installFakeSpeech({ available: ["available"] });
    const view = await start();
    const { user, dialog, field, calls } = view;
    await within(dialog).findByRole("button", MIC);
    const words: [keyof typeof SAID, string, string][] = [
      ["zh", "zh-CN", "库存里有多少显示器？"],
      ["hi", "hi-IN", "कितने मॉनिटर हैं?"],
    ];
    for (const [index, [id, tag, said]] of words.entries()) {
      await speak(view, id);
      await settle();
      await press(view, browser, index + 1);
      expect(browser.latest().lang).toBe(tag);
      act(() => {
        browser.latest().begin();
        browser.latest().hear([said, true]);
        browser.latest().end();
      });
      await waitFor(() => {
        expect(field).toHaveValue(said);
      });
      await user.type(field, "{Enter}");
      await waitFor(() => {
        expect(calls.asked).toHaveLength(index + 1);
      });
      await waitFor(() => {
        expect(within(dialog).getAllByText("An answer.")).toHaveLength(
          index + 1,
        );
      });
    }
    expect(calls.asked.map((a) => a.question)).toEqual(
      words.map(([, , said]) => said),
    );
  });
});
