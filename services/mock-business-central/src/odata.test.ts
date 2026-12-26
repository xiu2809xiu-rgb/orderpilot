import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseFilter } from "./odata.js";
import { Client, startHarness, type Harness } from "./test-harness.js";

describe("paging and $filter", () => {
  let h: Harness;
  let api: Client;
  beforeAll(async () => {
    h = await startHarness(7);
    api = new Client(h);
  });
  afterAll(async () => {
    await h.close();
  });

  interface Page {
    value: { number: string; displayName: string }[];
    "@odata.nextLink"?: string;
  }

  it("cuts a list at the page size and gives a next link that leads on", async () => {
    const first = await api.get<Page>("customers");
    expect(first.body.value).toHaveLength(7);
    const link = first.body["@odata.nextLink"];
    expect(link).toContain("$skip=7");
    const second = await api.send<Page>("GET", String(link));
    expect(second.body.value[0]?.number).toBe(h.dataset.customers[7]?.no);
  });

  it("reaches every row by following the links, with none twice", async () => {
    const rows = await api.all("customers");
    expect(rows.map((r) => r.number)).toEqual(
      h.dataset.customers.map((c) => c.no),
    );
  });

  it("honours $top and $skip, and stops the links at the end of what $top asked for", async () => {
    const res = await api.get<Page>("customers?$top=3&$skip=2");
    expect(res.body.value.map((r) => r.number)).toEqual(
      h.dataset.customers.slice(2, 5).map((c) => c.no),
    );
    expect(res.body["@odata.nextLink"]).toBeUndefined();
    const wide = await api.get<Page>("customers?$top=10");
    expect(wide.body.value).toHaveLength(7);
    expect(wide.body["@odata.nextLink"]).toContain("$top=3");
    const last = await api.send<Page>(
      "GET",
      String(wide.body["@odata.nextLink"]),
    );
    expect(last.body.value).toHaveLength(3);
    expect(last.body["@odata.nextLink"]).toBeUndefined();
  });

  it("refuses a $top or $skip that is not a whole number, and a $top that is too large", async () => {
    for (const bad of [
      "$top=abc",
      "$top=-1",
      "$skip=1.5",
      "$top=20001",
      "$skip=",
      "$top=1&$top=2",
    ]) {
      const res = await api.get(`customers?${bad}`);
      expect(res.status, bad).toBe(400);
      expect(res.body).toMatchObject({ error: { code: "BadRequest" } });
    }
  });

  it("filters on eq", async () => {
    const first = h.dataset.customers[2];
    const res = await api.get<Page>(
      `customers?$filter=number eq '${String(first?.no)}'`,
    );
    expect(res.body.value.map((r) => r.number)).toEqual([first?.no]);
  });

  it("filters on a bare id, and on a number or a boolean", async () => {
    const one = (await api.get<Page>("customers?$top=1")).body
      .value[0] as unknown as { id: string };
    const byId = await api.get<Page>(`customers?$filter=id eq ${one.id}`);
    expect(byId.body.value).toHaveLength(1);
    const byBool = await api.get<Page>(
      "customers?$filter=taxLiable eq false&$top=1",
    );
    expect(byBool.body.value).toHaveLength(1);
    const byNumber = await api.get<Page>("items?$filter=inventory eq 0");
    expect(byNumber.status).toBe(200);
  });

  it("filters on startswith, and joins conditions with and", async () => {
    const res = await api.all("customers?$filter=startswith(number,'C-001')");
    expect(res.map((r) => r.number)).toEqual(
      h.dataset.customers
        .filter((c) => c.no.startsWith("C-001"))
        .map((c) => c.no),
    );
    const both = await api.all(
      `customers?$filter=startswith(number,'C-00') and country eq 'IN'`,
    );
    expect(both.map((r) => r.number)).toEqual(
      h.dataset.customers
        .filter((c) => c.no.startsWith("C-00") && c.countryRegionCode === "IN")
        .map((c) => c.no),
    );
  });

  it("filters a line list by its document, and keeps the filter in the next link", async () => {
    const some = await api.all("salesOrderLines");
    const documentId = String(some[0]?.documentId);
    const mine = await api.all(
      `salesOrderLines?$filter=documentId eq ${documentId}`,
    );
    expect(mine.length).toBe(
      some.filter((l) => l.documentId === documentId).length,
    );
    const paged = await api.get<Page>(
      "customers?$filter=startswith(number,'C-0')",
    );
    expect(paged.body["@odata.nextLink"]).toContain("$filter=startswith");
  });

  it("reads a quote doubled inside text as one quote, and never as the end of it", async () => {
    const res = await api.get<Page>(
      "customers?$filter=displayName eq 'O''Brien and Sons'",
    );
    expect(res.status).toBe(200);
    expect(res.body.value).toHaveLength(0);
  });

  it("answers a filter that matches nothing with an empty list, not an error", async () => {
    const res = await api.get<Page>("customers?$filter=number eq 'C-9999'");
    expect(res.status).toBe(200);
    expect(res.body.value).toEqual([]);
  });

  it("refuses every filter beyond eq, and, startswith, as a 400, and never runs the text", async () => {
    const refused = [
      "number ne 'C-0001'",
      "number eq 'C-0001' or number eq 'C-0002'",
      "not (number eq 'C-0001')",
      "contains(displayName,'a')",
      "endswith(displayName,'a')",
      "balance gt 5",
      "balance lt 5",
      "tolower(number) eq 'c-0001'",
      "number in ('C-0001')",
      "(number eq 'C-0001')",
      "number eq 'C-0001' and",
      "number eq",
      "eq 'x'",
      "number eq 'unclosed",
      "number eq 1 eq 2",
      "process.exit(1)",
      "constructor eq 'x'",
      "displayName eq constructor",
      "displayName eq __proto__",
      "displayName eq toString",
      "number eq 'a';DROP TABLE x",
      "number eq `x`",
      "nonsense eq 'x'",
      "startswith(number,5)",
      "startswith(number 'C')",
    ];
    for (const filter of refused) {
      const res = await api.get(
        `customers?$filter=${encodeURIComponent(filter)}`,
      );
      expect(res.status, filter).toBe(400);
      expect(res.body, filter).toMatchObject({ error: { code: "BadRequest" } });
    }
  });

  it("refuses a filter that is too long, and too many conditions", async () => {
    const long = `number eq '${"x".repeat(1100)}'`;
    expect(
      (await api.get(`customers?$filter=${encodeURIComponent(long)}`)).status,
    ).toBe(400);
    const many = Array.from({ length: 11 }, () => "taxLiable eq false").join(
      " and ",
    );
    expect(
      (await api.get(`customers?$filter=${encodeURIComponent(many)}`)).status,
    ).toBe(400);
  });

  it("refuses the query options it does not serve, instead of ignoring them", async () => {
    for (const option of [
      "$orderby=number",
      "$select=number",
      "$expand=lines",
      "$count=true",
      "$skiptoken=5",
    ]) {
      const res = await api.get(`customers?${option}`);
      expect(res.status, option).toBe(400);
    }
  });
});

describe("the filter parser", () => {
  it("reads eq and startswith into clauses", () => {
    expect(parseFilter("a eq 'x' and startswith(b,'y')")).toEqual([
      { kind: "eq", field: "a", value: "x" },
      { kind: "startswith", field: "b", value: "y" },
    ]);
  });

  it("reads the literals of API v2.0", () => {
    expect(
      parseFilter(
        "a eq 5 and b eq -2.5 and c eq true and d eq null and e eq 2026-11-02",
      ),
    ).toEqual([
      { kind: "eq", field: "a", value: 5 },
      { kind: "eq", field: "b", value: -2.5 },
      { kind: "eq", field: "c", value: true },
      { kind: "eq", field: "d", value: null },
      { kind: "eq", field: "e", value: "2026-11-02" },
    ]);
  });
});
