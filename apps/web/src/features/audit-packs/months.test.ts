import { afterEach, describe, expect, it, vi } from "vitest";
import { monthsToPack } from "./months";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the months a pack can be made of", () => {
  it("are this one and the two years before it, the newest first", () => {
    const months = monthsToPack(new Date("2026-12-10T03:00:00Z"));
    expect(months).toHaveLength(25);
    expect(months[0]).toEqual({ value: "2026-12", label: "December 2026" });
    expect(months[11]).toEqual({ value: "2026-01", label: "January 2026" });
    expect(months[12]).toEqual({ value: "2025-12", label: "December 2025" });
    expect(months.at(-1)).toEqual({ value: "2024-12", label: "December 2024" });
    const values = months.map(({ value }) => value);
    expect([...new Set(values)].toSorted().toReversed()).toEqual(values);
  });

  it("go by the calendar in Singapore, wherever the computer stands", () => {
    const newest = (at: string) => monthsToPack(new Date(at))[0]?.value;
    expect(newest("2026-12-31T15:59:59Z")).toBe("2026-12");
    expect(newest("2026-12-31T16:00:00Z")).toBe("2027-01");
  });

  it("are called what they are on a computer west of Greenwich too", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    // There it is still November when December begins in Greenwich.
    expect(new Date("2026-12-01T00:00:00Z").getMonth()).toBe(10);
    vi.resetModules();
    const { monthsToPack: there } = await import("./months");
    expect(there(new Date("2026-12-10T03:00:00Z"))[0]).toEqual({
      value: "2026-12",
      label: "December 2026",
    });
  });
});
