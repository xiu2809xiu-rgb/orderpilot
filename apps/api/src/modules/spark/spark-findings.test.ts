import type { DocumentSearch } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { FoundSource, SparkFinding } from "./spark-findings.js";
import { SparkRun } from "./spark-run.js";

// Through the run, as the tools and the service use it: what the app lists
// under an answer and which button it draws hang on what the answer did.

const idOf = (n: number) =>
  `0198a3c2-4b1e-7c4a-9f10-${String(n).padStart(12, "0")}`;

const paper = (n: number, close = false): FoundSource => ({
  kind: "document",
  id: idOf(n),
  label: `Document paper-${String(n)}.pdf`,
  found: {
    name: `paper-${String(n)}.pdf`,
    type: "PACKING_LIST",
    documentNo: null,
    poNo: "4500123",
    company: null,
    foundParts: [],
    close,
    readByAi: true,
  },
});

const PO: DocumentSearch = { search: "PO 4500123" };
const LISTS: DocumentSearch = { type: "PACKING_LIST" };
const NEWEST: DocumentSearch = {};

const finding = (
  asked: DocumentSearch,
  papers: readonly FoundSource[],
  over: Partial<SparkFinding> = {},
): SparkFinding => ({
  asked,
  papers,
  matched: papers.length,
  ifNothing: "documents",
  ...over,
});

const runOf = (...findings: SparkFinding[]): SparkRun => {
  const run = new SparkRun();
  for (const one of findings) run.addFinding(one);
  return run;
};

const read = (n: number, page = 1) => ({
  kind: "document" as const,
  id: idOf(n),
  label: `Document paper-${String(n)}.pdf, page ${String(page)}`,
  page,
});
const offer = (n: number) => ({
  place: "document" as const,
  id: idOf(n),
  name: `paper-${String(n)}.pdf`,
});

const listedIn = (run: SparkRun): number[] =>
  run.sources.flatMap(({ id, found }) =>
    found === undefined ? [] : [Number(id.slice(-12))],
  );

describe("the papers that the app lists under an answer", () => {
  it("are those of a search, in the order of the Documents page", () => {
    expect(
      listedIn(runOf(finding(PO, [paper(3), paper(1), paper(2)]))),
    ).toEqual([3, 1, 2]);
  });

  it("stand there once each after two searches, and one that matches is not called close", () => {
    const run = runOf(
      finding(LISTS, [paper(4, true), paper(1, true)]),
      finding(PO, [paper(1), paper(2)]),
    );
    expect(listedIn(run)).toEqual([1, 2, 4]);
    expect(run.sources.map(({ found }) => found?.close)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("stay when one of them was read, and what was read stands first", () => {
    const run = runOf(finding(PO, [paper(1), paper(2)]));
    run.addSources([read(2)]);
    expect(run.sources).toEqual([read(2), paper(1), paper(2)]);
  });

  it("leave out the one that has a button of its own", () => {
    const run = runOf(finding(PO, [paper(1), paper(2)]));
    run.addPlace(offer(1));
    expect(listedIn(run)).toEqual([2]);
  });

  it("are the newest uploads only while nothing came of them", () => {
    const newest = finding(NEWEST, [paper(1), paper(2)]);
    expect(listedIn(runOf(newest))).toEqual([1, 2]);

    const answered = runOf(newest);
    answered.addSources([read(1)]);
    expect(answered.sources).toEqual([read(1)]);
    expect(answered.opens).toEqual([]);

    const offered = runOf(newest);
    offered.addPlace(offer(1));
    expect(offered.sources).toEqual([]);
    expect(offered.opens).toEqual([offer(1)]);

    // A search that found something says more than the list before it.
    expect(listedIn(runOf(newest, finding(PO, [paper(2)])))).toEqual([2]);
    // One that found nothing does not.
    expect(listedIn(runOf(finding(PO, []), newest))).toEqual([1, 2]);
  });

  it("are at most twenty with everything else that was looked at", () => {
    const run = runOf(
      finding(
        PO,
        Array.from({ length: 8 }, (_, n) => paper(n)),
      ),
      finding(
        LISTS,
        Array.from({ length: 8 }, (_, n) => paper(n + 8)),
      ),
    );
    run.addSources(
      Array.from({ length: 6 }, (_, n) => ({
        kind: "order" as const,
        id: `SO-000${String(n)}`,
        label: "Order",
      })),
    );
    expect(run.sources).toHaveLength(20);
    expect(run.sources.filter(({ kind }) => kind === "order")).toHaveLength(6);
  });

  it("hold none that the contract does not take, so that the stored answer still reads", () => {
    const nameless = paper(1);
    const run = runOf(
      finding(PO, [
        { ...nameless, found: { ...nameless.found, name: "" } },
        paper(2),
      ]),
    );
    expect(listedIn(run)).toEqual([2]);
  });
});

describe("the button to all that was found", () => {
  it("opens the same search, and says how many matched", () => {
    const run = runOf(finding(PO, [paper(1), paper(2)], { matched: 12 }));
    expect(run.opens).toEqual([
      { place: "documents", find: { filters: PO, matched: 12 } },
    ]);
    // Asked again in the same words it is still one search.
    run.addFinding(finding(PO, [paper(1), paper(2)], { matched: 12 }));
    expect(run.opens).toEqual([
      { place: "documents", find: { filters: PO, matched: 12 } },
    ]);
  });

  it("is there for the newest uploads as well, and for what only comes close", () => {
    expect(runOf(finding(NEWEST, [paper(1), paper(2)])).opens).toEqual([
      { place: "documents", find: { filters: NEWEST, matched: 2 } },
    ]);
    expect(
      runOf(finding(PO, [paper(1, true), paper(2, true)])).opens,
    ).toHaveLength(1);
  });

  it("is not there for one paper, which is its own way", () => {
    expect(runOf(finding(PO, [paper(1)])).opens).toEqual([]);
    expect(
      runOf(finding(PO, [paper(1)]), finding(LISTS, [paper(2)])).opens,
    ).toEqual([]);
  });

  it("opens the page alone after two searches, because it cannot say which", () => {
    expect(
      runOf(finding(PO, [paper(1), paper(2)]), finding(LISTS, [paper(3)]))
        .opens,
    ).toEqual([{ place: "documents" }]);
    // A search that found nothing leaves the other one the only one.
    expect(
      runOf(finding({ ...PO, ...LISTS }, []), finding(PO, [paper(1), paper(2)]))
        .opens,
    ).toEqual([{ place: "documents", find: { filters: PO, matched: 2 } }]);
  });

  it("takes the place of a plain button for the same page, and stands before the others", () => {
    const run = runOf(finding(PO, [paper(1), paper(2)]));
    expect(run.addPlace({ place: "documents" })).toBe("kept");
    expect(run.addPlace({ place: "orders" })).toBe("kept");
    expect(run.opens).toEqual([
      { place: "documents", find: { filters: PO, matched: 2 } },
      { place: "orders" },
    ]);
  });

  it("counts as one of the three, so that no button is promised which then goes", () => {
    const run = runOf(finding(PO, [paper(1), paper(2)]));
    expect(run.addPlace({ place: "orders" })).toBe("kept");
    expect(run.addPlace({ place: "items" })).toBe("kept");
    expect(run.hasRoomFor("document", idOf(9))).toBe(false);
    expect(run.addPlace({ place: "home" })).toBe("full");
    expect(run.opens).toHaveLength(3);

    // Three were promised before the search: they stay, and it goes.
    const late = new SparkRun();
    for (const place of ["orders", "items", "home"] as const) {
      expect(late.addPlace({ place })).toBe("kept");
    }
    late.addFinding(finding(PO, [paper(1), paper(2)]));
    expect(late.opens.map(({ place }) => place)).toEqual([
      "orders",
      "items",
      "home",
    ]);
  });
});

describe("the button when nothing was found", () => {
  it("leads to the uploads, or to the upload page when there are none", () => {
    expect(runOf(finding(PO, [])).opens).toEqual([{ place: "documents" }]);
    expect(runOf(finding(PO, [], { ifNothing: "upload" })).opens).toEqual([
      { place: "upload" },
    ]);
  });

  it("gives way to anything that was offered, and to papers of another search", () => {
    const run = runOf(finding(PO, []));
    const order = {
      place: "order" as const,
      id: "SO-0041",
      tab: "documents" as const,
    };
    run.addPlace(order);
    expect(run.opens).toEqual([order]);
    expect(runOf(finding(PO, []), finding(LISTS, [paper(1)])).opens).toEqual(
      [],
    );
  });

  it("is not there when no search was made", () => {
    expect(new SparkRun().opens).toEqual([]);
  });
});
