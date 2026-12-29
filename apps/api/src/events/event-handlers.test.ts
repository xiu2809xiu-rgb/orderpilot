import { describe, expect, it } from "vitest";
import { EventHandlers } from "./event-handlers.js";
import type { EventCompleter, EventHandler } from "./event-types.js";

const handler = (
  name: string,
  event: "document.confirmed" | "document.reopened" = "document.reopened",
): EventHandler => ({ name, event, handle: () => Promise.resolve() });

const completer: EventCompleter<"document.confirmed"> = {
  event: "document.confirmed",
  complete: (data) => Promise.resolve(data),
};

describe("EventHandlers", () => {
  it("answers the handlers of one event, in the order they were registered", () => {
    const handlers = new EventHandlers();
    const [first, other, second] = [
      handler("checks.first"),
      handler("checks.other", "document.confirmed"),
      handler("tracker.second"),
    ];
    for (const one of [first, other, second]) handlers.register(one);
    expect(handlers.of("document.reopened")).toEqual([first, second]);
    expect(handlers.of("document.confirmed")).toEqual([other]);
    expect(handlers.of("check.completed")).toEqual([]);
  });

  it("refuses a name that is taken, for another event too, because deliveries are noted by it", () => {
    const handlers = new EventHandlers();
    handlers.register(handler("checks.first"));
    expect(() => {
      handlers.register(handler("checks.first", "document.confirmed"));
    }).toThrow(/checks\.first/);
    expect(handlers.of("document.confirmed")).toEqual([]);
  });

  it("holds one completer for an event, and none until a module gives it", () => {
    const handlers = new EventHandlers();
    expect(handlers.completerOf("document.confirmed")).toBeNull();
    handlers.completeWith(completer);
    expect(handlers.completerOf("document.confirmed")).toBe(completer);
    expect(() => {
      handlers.completeWith({ ...completer });
    }).toThrow(/completer already/);
    expect(handlers.completerOf("document.confirmed")).toBe(completer);
  });
});
