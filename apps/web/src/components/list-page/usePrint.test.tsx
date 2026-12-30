import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import { useToastStore } from "@/components/common/toast";
import i18n from "@/i18n";
import { must } from "@/test/must";
import type * as Printing from "./printDocument";
import type { PrintJob } from "./printDocument";
import { usePrint, type PrintSource } from "./usePrint";

interface Row {
  no: string;
}
const runs = vi.hoisted(
  () =>
    [] as {
      job: PrintJob<{ no: string }>;
      close: () => void;
      fail: (why: Error) => void;
    }[],
);
vi.mock("./printDocument", async (importOriginal) => ({
  ...(await importOriginal<typeof Printing>()),
  printRows: (job: PrintJob<{ no: string }>) =>
    new Promise<void>((resolve, reject) => {
      runs.push({ job, close: resolve, fail: reject });
    }),
}));

beforeAll(async () => {
  await i18n.loadNamespaces(["list-page", "components"]);
});
afterEach(() => {
  runs.length = 0;
  vi.useRealTimers();
});

const columns: readonly DataTableColumn<Row>[] = [
  { id: "no", header: "No.", cell: (row) => row.no, exportValue: (r) => r.no },
  { id: "menu", header: "Row actions", cell: () => null },
];

function print(source: Partial<PrintSource<Row>> = {}) {
  const view = renderHook(() =>
    usePrint<Row>({
      title: "Customers",
      filters: [],
      columns,
      rows: [{ no: "C-0001" }],
      ...source,
    }),
  );
  const start = () => {
    act(() => {
      void view.result.current.start();
    });
    return must(runs.at(-1));
  };
  return { ...view, start };
}
const messages = () =>
  useToastStore.getState().items.map(({ message }) => message);

describe("usePrint", () => {
  it("gives the printout its words, and only the columns that have a value", () => {
    vi.useFakeTimers({ now: new Date("2026-12-29T16:05:00Z") });
    const { job } = print({
      filters: ["Country: India", "Late only"],
    }).start();
    expect(job.words).toMatchObject({
      title: "Customers",
      filters: "Filters: Country: India; Late only",
      // After midnight in Singapore, wherever the person sits.
      printedOn: expect.stringMatching(
        /^Printed 30 Dec 2026, 12:05\sam$/,
      ) as string,
      demo: "Synthetic demo data",
      pageOf: "Page {{page}} of {{pages}}",
    });
    expect([1, 4_800].map(job.words.rows)).toEqual(["1 row", "4,800 rows"]);
    expect(job.columns.map(({ id }) => id)).toEqual(["no"]);
    expect(print().start().job.words.filters).toBe("Filters: none");
  });

  it("prints the rows on screen, or every page where the list can say them", async () => {
    const pagesOf = async ({ pages }: PrintJob<Row>) => {
      const all: string[][] = [];
      for await (const { rows } of pages) all.push(rows.map(({ no }) => no));
      return all;
    };
    expect(await pagesOf(print().start().job)).toEqual([["C-0001"]]);
    const pages = async function* () {
      await Promise.resolve();
      yield { rows: [{ no: "C-0001" }, { no: "C-0002" }], total: 3 };
      yield { rows: [{ no: "C-0003" }], total: 3 };
    };
    expect(await pagesOf(print({ pages }).start().job)).toEqual([
      ["C-0001", "C-0002"],
      ["C-0003"],
    ]);
  });

  it("is one print when it is asked for twice before the page has drawn it", async () => {
    const { result } = print();
    act(() => {
      void result.current.start();
      void result.current.start();
    });
    expect(runs).toHaveLength(1);
    expect(result.current.running).toBe(true);
    await act(async () => {
      must(runs[0]).close();
      await Promise.resolve();
    });
    expect(result.current.running).toBe(false);
  });

  it("says so when it failed, and can be started again", async () => {
    const { start, result } = print();
    const { fail } = start();
    await act(async () => {
      fail(new Error("no frame"));
      await Promise.resolve();
    });
    expect(messages()).toEqual([
      "Could not prepare the print view. Try again.",
    ]);
    expect(result.current.running).toBe(false);
    start();
    expect(runs).toHaveLength(2);
  });

  it("ends without a word when its list is left", async () => {
    const { start, unmount } = print();
    const { job, fail } = start();
    expect(job.signal?.aborted).toBe(false);
    unmount();
    expect(job.signal?.aborted).toBe(true);
    await act(async () => {
      fail(new Error("stopped"));
      await Promise.resolve();
    });
    expect(messages()).toEqual([]);
  });
});
