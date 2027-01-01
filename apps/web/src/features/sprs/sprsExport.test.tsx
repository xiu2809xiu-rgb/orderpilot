import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { useToastStore } from "@/components/common/toast";
import i18n from "@/i18n";
import { server } from "@/test/server";
import {
  LIST,
  NUMBER,
  offer,
  PAGE_WORDS,
  renderSprs,
  rowOf,
  sprPage,
  sprRow,
} from "./sprsTestKit";

const files = vi.hoisted(() => [] as { name: string; lines: string[] }[]);
vi.mock("@/components/common/data-table/export/download", () => ({
  CSV_MIME: "text/csv",
  XLSX_MIME: "xlsx",
  downloadFile: (name: string, content: string) => {
    files.push({ name, lines: content.split("\r\n") });
  },
}));

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

beforeEach(() => {
  files.length = 0;
  offer();
});

it("writes every SPR that the filters leave into one file, in the order on the screen", async () => {
  const all = Array.from({ length: 203 }, (_, at) => sprRow(at + 1));
  const asked: string[] = [];
  server.use(
    http.get(LIST, ({ request }) => {
      const { searchParams } = new URL(request.url);
      asked.push(searchParams.toString());
      const page = Number(searchParams.get("page"));
      const size = Number(searchParams.get("pageSize"));
      const rows = all.slice((page - 1) * size, page * size);
      return HttpResponse.json(sprPage(rows, { total: all.length }));
    }),
  );
  renderSprs("/sprs?state=with-approvers&sort=needBy&direction=desc");
  await rowOf(1);
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Export as CSV" }),
  );
  await vi.waitFor(() => {
    expect(
      useToastStore.getState().items.map(({ message }) => message),
    ).toEqual(["The file was downloaded."]);
  });

  const rest = "state=with-approvers&sort=needBy&direction=desc";
  expect(asked).toEqual([
    `page=1&pageSize=25&${rest}`,
    `page=1&pageSize=200&${rest}`,
    `page=2&pageSize=200&${rest}`,
  ]);
  const [file] = files;
  expect(file?.name).toBe("sprs.csv");
  // One line for the names of the columns.
  expect(file?.lines).toHaveLength(204);
  expect(file?.lines.at(1)).toContain(NUMBER(1));
  expect(file?.lines.at(-1)).toContain(NUMBER(203));
});
