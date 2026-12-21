import { DOCUMENT_STATUSES, type DocumentStatus } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DocumentReadService } from "./document-read.service.js";
import type { DocumentActor, DocumentListRecord } from "./document-types.js";
import type { DocumentRepository } from "./document.repository.js";

const ME = "0198f2c8-0000-7000-8000-0000000000aa";
const SESSION = "0198f2c8-0000-7000-8000-0000000000bb";

const actorOf = (demo: boolean): DocumentActor => ({
  userId: ME,
  role: "SUPPORT",
  displayName: "Support",
  demo,
  sessionId: SESSION,
});

function setup(total = 0, rows: DocumentListRecord[] = []) {
  const asked: {
    scope: string;
    statuses: readonly DocumentStatus[];
    page: { page: number; pageSize: number };
  }[] = [];
  const repository = {
    pageInScope: (
      scope: string,
      statuses: readonly DocumentStatus[],
      page: { page: number; pageSize: number },
    ) => {
      asked.push({ scope, statuses, page });
      return Promise.resolve({ rows, total });
    },
  } as unknown as DocumentRepository;
  return { service: new DocumentReadService(repository), asked };
}

describe("DocumentReadService.list", () => {
  it("asks for the sign-in's own scope in a demo and the account's own otherwise", async () => {
    const { service, asked } = setup();
    await service.list(actorOf(true), { page: 1, pageSize: 25 });
    await service.list(actorOf(false), { page: 1, pageSize: 25 });
    expect(asked.map((a) => a.scope)).toEqual([
      `family:${SESSION}`,
      `user:${ME}`,
    ]);
  });

  it("asks for the eleven listed statuses when no state is given, never DELETED", async () => {
    const { service, asked } = setup();
    await service.list(actorOf(false), { page: 1, pageSize: 25 });
    expect(asked[0]?.statuses).toHaveLength(DOCUMENT_STATUSES.length - 1);
    expect(asked[0]?.statuses).not.toContain("DELETED");
  });

  it("asks for READ, REFUSED, BLOCKED_BY_POLICY and UNSUPPORTED for unsupported", async () => {
    const { service, asked } = setup();
    await service.list(actorOf(false), {
      page: 1,
      pageSize: 25,
      state: "unsupported",
    });
    expect([...(asked[0]?.statuses ?? [])].sort()).toEqual([
      "BLOCKED_BY_POLICY",
      "READ",
      "REFUSED",
      "UNSUPPORTED",
    ]);
  });

  it("passes page and page size through and returns them with the repository's total", async () => {
    const { service, asked } = setup(41);
    const page = await service.list(actorOf(false), { page: 3, pageSize: 10 });
    expect(asked[0]?.page).toEqual({ page: 3, pageSize: 10 });
    expect(page.meta).toEqual({ page: 3, pageSize: 10, total: 41 });
    expect(page.items).toEqual([]);
  });
});
