import { API_BASE_PATH, LIVE_LIST_NAMES } from "@orderpilot/shared";
import { act, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { LOOK_MS } from "@/lib/live/regular-look";
import { errorBody, json, sessionFor } from "@/test/fixtures";
import { lineAnswer, openLine } from "@/test/liveLine";
import { renderApp } from "@/test/render";

// The whole app at one address, for five minutes in which somebody looks at it
// and nobody touches it: what it asks the server for by itself.

const MINUTES = 5;
const LOOKS = (MINUTES * 60_000) / LOOK_MS;

/** The number on the bell, which is on every page. */
const BELL = "/workflows/reminders/for-me?";
/** The numbers in Support's menu, each beside the start of the list it counts. */
const IN_THE_MENU = [
  ["/workflows/tasks?", "/workflows/tasks?source=stored&pageSize=1"],
  ["/exceptions?", "/exceptions?state=OPEN&source=stored&pageSize=1"],
] as const;

const answers: Record<string, unknown> = {
  "GET /profile-pictures/mine": {
    data: {
      approved: null,
      pending: null,
      notice: null,
      uploads: { used: 0, limit: 10 },
    },
  },
};
/** An empty list, for every list that a page asks for. */
const NOTHING = {
  data: [],
  meta: { page: 1, pageSize: 50, total: 0, samples: 0, mock: false },
};
const LISTS = ["/orders", "/workflows", "/tracker", "/exceptions"];

type Fetch = ReturnType<typeof renderApp>["fetch"];

/** How often each address was asked for since the last clearing. */
function timesOf(fetch: Fetch): Map<string, number> {
  const times = new Map<string, number>();
  for (const [input] of fetch.mock.calls) {
    const { pathname, search } = new URL(
      input instanceof Request ? input.url : input.toString(),
      "http://localhost",
    );
    const address = pathname.slice(API_BASE_PATH.length) + search;
    times.set(address, (times.get(address) ?? 0) + 1);
  }
  return times;
}

/** The addresses that start so, without the one that a menu's number reads. */
const listAt = (times: Map<string, number>, start: string) =>
  [...times.keys()].find(
    (address) => address.startsWith(start) && !address.endsWith("pageSize=1"),
  );

/** Opens the page, and says what was asked for in the five minutes after that. */
async function fiveMinutesAt(path: string, own: string, live: () => Response) {
  const { fetch } = renderApp(path, {
    session: sessionFor("SUPPORT"),
    answer: (route) => {
      if (route === "GET /live") return live();
      if (route in answers) return json(200, answers[route]);
      return LISTS.some((list) => route.startsWith(`GET ${list}`))
        ? json(200, NOTHING)
        : undefined;
    },
  });
  await waitFor(() => {
    expect(listAt(timesOf(fetch), own)).toBeDefined();
    expect(timesOf(fetch).has("/live")).toBe(true);
  });
  // What the page asks for when it opens, and once more when the line opens, is no clock.
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  fetch.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(MINUTES * 60_000));
  return timesOf(fetch);
}

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    "components",
    "directions-home",
    "directions-orders",
    "directions-parts",
    "home",
    "list-page",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  ["/", "/workflows/tasks?source=stored"],
  ["/orders", "/orders?"],
  ["/workflows", "/workflows/tasks?source=stored"],
  ["/exceptions", "/exceptions?"],
])("the page at %s", (path, own) => {
  it("asks for no live list by the clock while the server tells of changes", async () => {
    const line = openLine();
    setInterval(() => {
      line.say(": still here\n\n");
    }, 25_000);
    const times = await fiveMinutesAt(path, own, () => lineAnswer(line));
    // Once is a part of the page that came late.
    const again = [...times].filter(
      ([address, count]) =>
        count > 1 &&
        LIVE_LIST_NAMES.some((list) => address.startsWith(`/${list}`)),
    );
    expect(again).toEqual([]);
  });

  it("asks for its list and for the numbers every half minute while it cannot", async () => {
    const times = await fiveMinutesAt(path, own, () =>
      json(503, errorBody("UPSTREAM_UNAVAILABLE")),
    );
    expect(times.get(listAt(times, own) ?? "")).toBe(LOOKS);
    expect(times.get(listAt(times, BELL) ?? "")).toBe(LOOKS);
    for (const [list, number] of IN_THE_MENU) {
      // The number of the page's own list comes with the page.
      expect(times.get(number) ?? 0).toBe(own.startsWith(list) ? 0 : LOOKS);
    }
  });
});
