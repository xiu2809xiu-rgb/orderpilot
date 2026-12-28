import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { held } from "@/test/held";
import { useToastStore } from "../toast";
import { Toaster } from "../Toaster";
import type { ExportOptions } from "./ExportMenu";
import { MoreExport } from "./MoreExport";
import type { DataTableColumn } from "./types";

const excel = vi.hoisted(() => ({ asked: false, fails: false }));
vi.mock("./export/excel", () => {
  excel.asked = true;
  return {
    toXlsx: () =>
      excel.fails
        ? Promise.reject(new Error("no file"))
        : Promise.resolve(new ArrayBuffer(8)),
  };
});
const files = vi.hoisted(() => [] as string[]);
vi.mock("./export/download", () => ({
  CSV_MIME: "text/csv",
  XLSX_MIME: "xlsx",
  downloadFile: (name: string) => {
    files.push(name);
  },
}));

interface Row {
  no: string;
}
const columns: readonly DataTableColumn<Row>[] = [
  { id: "no", header: "No.", cell: (row) => row.no, exportValue: (r) => r.no },
];
const ROWS: readonly Row[] = [{ no: "C-0001" }, { no: "C-0002" }];

beforeEach(() => {
  files.length = 0;
  excel.fails = false;
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

type LoadRows = NonNullable<ExportOptions<Row>["loadRows"]>;

function show(loadRows: LoadRows, listOpen = true) {
  const page = (open: boolean) => (
    <>
      {open ? (
        <MoreExport
          columns={columns}
          rows={ROWS}
          options={{ fileName: "customers", loadRows }}
        />
      ) : null}
      <Toaster />
    </>
  );
  const { rerender } = render(page(listOpen));
  return {
    leave: () => {
      rerender(page(false));
    },
  };
}

const user = userEvent.setup();
async function choose(name: string) {
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.click(await screen.findByRole("menuitem", { name }));
}
const messages = () =>
  useToastStore.getState().items.map(({ kind, message }) => [kind, message]);

describe("an export", () => {
  // The first: a module is loaded once, and every later test finds it there.
  it("asks for Excel's library while the rows are still on their way", async () => {
    const wait = held();
    show(async () => {
      await wait.promise;
      return ROWS;
    });
    expect(excel.asked).toBe(false);
    await choose("Export as Excel");
    await waitFor(() => {
      expect(excel.asked).toBe(true);
    });
    expect(files).toEqual([]);
    wait.release();
    await waitFor(() => {
      expect(files).toEqual(["customers.xlsx"]);
    });
  });

  it("shows in the corner how many rows are in, and says there when the file is", async () => {
    const wait = held();
    show(async (tell) => {
      tell?.(1, 2);
      await wait.promise;
      tell?.(2, 2);
      return ROWS;
    });
    await choose("Export as CSV");
    expect(await screen.findByText("1 of 2 rows")).toBeVisible();
    expect(files).toEqual([]);
    expect(messages()).toEqual([]);
    wait.release();
    expect(await screen.findByText("The file was downloaded.")).toBeVisible();
    expect(files).toEqual(["customers.csv"]);
    expect(messages()).toEqual([["done", "The file was downloaded."]]);
    // Its place is taken: how far it was is of no use any more.
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("takes no second one until it has ended", async () => {
    const wait = held();
    const loadRows = vi.fn(async () => {
      await wait.promise;
      return ROWS;
    });
    show(loadRows);
    await choose("Export as CSV");
    await user.click(screen.getByRole("button", { name: "More" }));
    for (const name of ["Export as CSV", "Export as Excel"]) {
      const item = await screen.findByRole("menuitem", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      await user.click(item);
      // It stays open, so the press is not lost without a sign.
      expect(screen.getByRole("menu")).toBeVisible();
    }
    expect(loadRows).toHaveBeenCalledTimes(1);
    wait.release();
    await waitFor(() => {
      expect(files).toEqual(["customers.csv"]);
    });
    expect(
      screen.getByRole("menuitem", { name: "Export as CSV" }),
    ).not.toHaveAttribute("aria-disabled");
    await user.click(screen.getByRole("menuitem", { name: "Export as Excel" }));
    await waitFor(() => {
      expect(files).toEqual(["customers.csv", "customers.xlsx"]);
    });
  });

  it("goes on when the person leaves the list meanwhile", async () => {
    const wait = held();
    const { leave } = show(async (tell) => {
      tell?.(1, 2);
      await wait.promise;
      return ROWS;
    });
    await choose("Export as CSV");
    expect(await screen.findByText("1 of 2 rows")).toBeVisible();
    leave();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(screen.getByText("1 of 2 rows")).toBeVisible();
    wait.release();
    expect(await screen.findByText("The file was downloaded.")).toBeVisible();
    expect(files).toEqual(["customers.csv"]);
  });

  it.each([
    ["the rows do not come", () => Promise.reject(new Error("down")), false],
    ["the file cannot be made", () => Promise.resolve(ROWS), true],
  ])("says so in the corner when %s", async (_, loadRows, noFile) => {
    excel.fails = noFile;
    show(loadRows);
    await choose("Export as Excel");
    expect(
      await screen.findByText("The export failed. Try again."),
    ).toBeVisible();
    expect(messages()).toEqual([["error", "The export failed. Try again."]]);
    expect(files).toEqual([]);
    // It can be tried again, and nothing beside the button moved.
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(
      await screen.findByRole("menuitem", { name: "Export as Excel" }),
    ).not.toHaveAttribute("aria-disabled");
  });

  it.each([
    ["signed out", null],
    ["been followed by somebody else", sessionFor("AUDITOR")],
  ])(
    "gives no file and says nothing when the person has %s",
    async (_, session) => {
      const good = held();
      const bad = held();
      const answers = [good, bad];
      let pages = 0;
      const loadRows = vi.fn<LoadRows>(async (tell) => {
        const answer = answers[loadRows.mock.calls.length - 1];
        pages += 1;
        tell?.(1, 2);
        await answer?.promise;
        if (answer === bad) throw new Error("signed out");
        tell?.(1, 2);
        // The next page would be asked for with the other person's cookies.
        pages += 1;
        return ROWS;
      });
      show(loadRows);
      for (const answer of answers) {
        useSessionStore.setState({
          status: "active",
          session: sessionFor("SUPPORT"),
        });
        await choose("Export as CSV");
        expect(await screen.findByText("1 of 2 rows")).toBeVisible();
        act(() => {
          useSessionStore.setState({
            status: session ? "active" : "anonymous",
            session,
          });
        });
        // How far it was goes with them, not only when the next page comes.
        expect(screen.queryByText("1 of 2 rows")).toBeNull();
        answer.release();
        await user.click(screen.getByRole("button", { name: "More" }));
        await waitFor(() => {
          expect(
            screen.getByRole("menuitem", { name: "Export as CSV" }),
          ).not.toHaveAttribute("aria-disabled");
        });
        await user.keyboard("{Escape}");
      }
      expect(loadRows).toHaveBeenCalledTimes(2);
      expect(pages).toBe(2);
      expect(files).toEqual([]);
      expect(messages()).toEqual([]);
    },
  );
});
