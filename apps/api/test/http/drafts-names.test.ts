import {
  draftListResponseSchema,
  draftResponseSchema,
  type Draft,
  type Role,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { UserRepository } from "../../src/users/user.repository.js";
import { call } from "../support/auth.js";
import {
  DRAFTS,
  UNKNOWN_ID,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// A draft says who drafted, edited, discarded and sent it (P-87 step 3, ADR
// 0104). Only Support may write, so the earlier people of a draft are set on
// the stored row by hand: four different names show that each comes from its
// own id. One send, under the route's ten a minute.

describe("the names on a draft", () => {
  let h: SendHarness;
  const people = {} as Record<
    "support" | "finance" | "warehouse",
    { id: string; displayName: string }
  >;

  beforeAll(async () => {
    h = await startSendHarness();
    const userOf = (role: Role) =>
      h.db().user.findFirstOrThrow({
        where: { role },
        select: { id: true, displayName: true },
      });
    people.support = await userOf("SUPPORT");
    people.finance = await userOf("FINANCE");
    people.warehouse = await userOf("WAREHOUSE");
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  const asIfWritten = (
    id: string,
    data: { draftedById?: string; editedById?: string; editedAt?: Date },
  ) => h.db().draft.update({ where: { id }, data });

  const answerOf = (res: { status: number; text: string; body: unknown }) => {
    expect(res.status, res.text).toBeLessThan(300);
    return draftResponseSchema.parse(res.body).data;
  };

  const inList = async (draft: Draft): Promise<Draft | undefined> => {
    const res = await call(
      h.t,
      h.browser("SUPPORT"),
      "get",
      `${DRAFTS}?subjectNo=${draft.subjectNo}`,
    );
    return draftListResponseSchema
      .parse(res.body)
      .data.find((found) => found.id === draft.id);
  };

  it("names the person who drafted it, on the answer to create, to a read and in the list", async () => {
    const draft = await h.createDraft();
    const expected = {
      draftedById: people.support.id,
      draftedByName: people.support.displayName,
      editedByName: null,
      discardedByName: null,
      sentByName: null,
    };
    expect(draft).toMatchObject(expected);
    expect(await h.read(draft.id)).toMatchObject(expected);
    expect(await inList(draft)).toMatchObject(expected);
  });

  it("names who drafted it and who edited it, each from their own id", async () => {
    const draft = await h.createDraft();
    await asIfWritten(draft.id, { draftedById: people.finance.id });
    const edited = answerOf(
      await h.patch(draft.id, { version: 1, subject: "Edited" }),
    );
    const expected = {
      draftedByName: people.finance.displayName,
      editedByName: people.support.displayName,
    };
    expect(edited).toMatchObject(expected);
    expect(await inList(draft)).toMatchObject(expected);
  });

  it("names who discarded it", async () => {
    const draft = await h.createDraft();
    await asIfWritten(draft.id, {
      draftedById: people.finance.id,
      editedById: people.warehouse.id,
      editedAt: new Date(),
    });
    const discarded = answerOf(await h.discard(draft.id, { version: 1 }));
    const expected = {
      draftedByName: people.finance.displayName,
      editedByName: people.warehouse.displayName,
      discardedByName: people.support.displayName,
      sentByName: null,
    };
    expect(discarded).toMatchObject(expected);
    expect(await h.read(draft.id)).toMatchObject(expected);
  });

  it("names who sent it, on the send answer itself", async () => {
    const draft = await h.createDraft();
    await asIfWritten(draft.id, {
      draftedById: people.finance.id,
      editedById: people.warehouse.id,
      editedAt: new Date(),
    });
    const sent = answerOf(await h.send(draft.id, { version: 1 }));
    const expected = {
      draftedByName: people.finance.displayName,
      editedByName: people.warehouse.displayName,
      discardedByName: null,
      sentById: people.support.id,
      sentByName: people.support.displayName,
    };
    expect(sent).toMatchObject(expected);
    expect(await h.read(draft.id)).toMatchObject(expected);
  });

  it("says null for a person who is gone and keeps the id", async () => {
    const draft = await h.createDraft();
    await asIfWritten(draft.id, { draftedById: UNKNOWN_ID });
    expect(await h.read(draft.id)).toMatchObject({
      draftedById: UNKNOWN_ID,
      draftedByName: null,
    });
    expect(await inList(draft)).toMatchObject({ draftedByName: null });
  });

  it("reads the names of a page in one query, however many drafts it holds", async () => {
    const orderNo = h.freshOrderNo();
    for (const draftedById of [
      people.finance.id,
      people.warehouse.id,
      people.support.id,
    ]) {
      const draft = await h.createDraft({}, orderNo);
      await asIfWritten(draft.id, { draftedById });
    }
    const spy = vi.spyOn(UserRepository.prototype, "namesByIds");
    try {
      const res = await call(
        h.t,
        h.browser("SUPPORT"),
        "get",
        `${DRAFTS}?subjectNo=${orderNo}`,
      );
      const { data } = draftListResponseSchema.parse(res.body);
      expect(data).toHaveLength(3);
      expect(data.map((d) => d.draftedByName).sort()).toEqual(
        [
          people.finance.displayName,
          people.warehouse.displayName,
          people.support.displayName,
        ].sort(),
      );
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
