import {
  DEFAULT_ROLE_PERMISSIONS,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import { sourcesOf } from "../spark-message.mapper.js";
import { SparkRun } from "../spark-run.js";
import { searchHelpTool } from "./search-help.tool.js";
import { helpResultSchema } from "./spark-help-results.js";

function setup(role: Role, held = DEFAULT_ROLE_PERMISSIONS[role]) {
  const ask = vi.fn((request: { permission: Permission }) =>
    Promise.resolve({ allowed: held.includes(request.permission) }),
  );
  const run = new SparkRun();
  const tool = searchHelpTool({ ask }, run);
  const search = async (question: string) =>
    helpResultSchema.parse(
      await tool.execute(tool.inputSchema.parse({ question }), {
        actor: { userId: "u-1", role },
        traceId: "t-1",
        signal: new AbortController().signal,
      }),
    );
  return { ask, run, tool, search };
}

describe("search_help", () => {
  it("gives the page that answers, names it as a source and offers the place where it is done", async () => {
    const t = setup("FINANCE");
    const result = await t.search("How do I confirm a payment?");
    expect(result.covered).toBe(true);
    expect(result.pages[0]).toMatchObject({
      id: "confirm-payment",
      title: "Confirm a customer's payment",
      doneByAsker: true,
    });
    expect(t.run.sources).toEqual([
      {
        kind: "help",
        id: "confirm-payment",
        label: "Confirm a customer's payment",
      },
    ]);
    // What is stored with an answer is read back through the contract.
    expect(sourcesOf(t.run.sources)).toEqual(t.run.sources);
    expect(t.run.opens).toEqual([{ place: "tasks" }]);
  });

  it("offers a section of Settings, and no place for what is done on any page", async () => {
    const theme = setup("SUPPORT");
    await theme.search("change the theme");
    expect(theme.run.opens).toEqual([
      { place: "settings", section: "appearance" },
    ]);
    const undo = setup("SUPPORT");
    expect((await undo.search("undo")).covered).toBe(true);
    expect(undo.run.opens).toEqual([]);
  });

  it("offers no place to a role whose job it is not", async () => {
    const t = setup("WAREHOUSE");
    expect(
      (await t.search("How do I confirm a payment?")).pages[0]?.doneByAsker,
    ).toBe(false);
    expect(t.run.opens).toEqual([]);
    expect(t.run.sources).toHaveLength(1);
  });

  it("offers no place that a System admin has taken from the role since", async () => {
    const usual = setup("SUPPORT");
    await usual.search("How do I upload a customer's PO?");
    expect(usual.run.opens).toEqual([{ place: "upload" }]);

    const less = setup(
      "SUPPORT",
      DEFAULT_ROLE_PERMISSIONS.SUPPORT.filter(
        (one) => one !== "documents.upload",
      ),
    );
    expect(
      (await less.search("How do I upload a customer's PO?")).covered,
    ).toBe(true);
    expect(less.run.opens).toEqual([]);
    expect(less.ask).toHaveBeenCalledWith({
      actor: { userId: "u-1", role: "SUPPORT" },
      permission: "documents.upload",
      toolName: "search_help",
      traceId: "t-1",
    });
  });

  it("offers the guide itself when no page answers", async () => {
    const t = setup("SUPPORT");
    expect(await t.search("How do I bake a cake?")).toEqual({
      covered: false,
      words: [],
      pages: [],
    });
    expect(t.run.sources).toEqual([]);
    expect(t.run.opens).toEqual([{ place: "settings", section: "help" }]);
    // Pages that only come close are named, and the button goes to none of them.
    const close = setup("SUPPORT");
    const result = await close.search("How do I reserve stock for a customer?");
    expect(result.covered).toBe(false);
    expect(close.run.sources).toHaveLength(result.pages.length);
    expect(result.pages.length).toBeGreaterThan(0);
    expect(close.run.opens).toEqual([{ place: "settings", section: "help" }]);
  });

  it("asks the loop for spark.use, and takes a question of up to 300 characters and nothing empty", () => {
    const { tool } = setup("SUPPORT");
    expect(tool.permission).toBe("spark.use");
    const takes = (question: unknown) =>
      tool.inputSchema.safeParse({ question }).success;
    expect(takes("upload a PO")).toBe(true);
    expect(takes("x".repeat(300))).toBe(true);
    expect(takes("x".repeat(301))).toBe(false);
    expect(takes("   ")).toBe(false);
    expect(takes(undefined)).toBe(false);
  });
});
