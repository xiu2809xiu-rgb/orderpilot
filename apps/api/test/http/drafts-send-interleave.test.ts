import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../../src/database/prisma.service.js";
import { Database } from "../../src/database/database.js";
import { DraftRepository } from "../../src/modules/drafts/draft.repository.js";
import {
  codeOf,
  startSendHarness,
  type SendHarness,
} from "../support/drafts-send-harness.js";

// An edit that commits after the send's first look at the draft and before it
// takes the row lock. The send is at version 1 and the row is then at 2, so
// the version must be checked again under the lock, and the text that the
// person did not see must never be sent. One send in this file.

describe("an edit that lands between the send's read and its lock", () => {
  let h: SendHarness;
  let armed: { id: string } | null = null;

  beforeAll(async () => {
    h = await startSendHarness({
      override: (builder) =>
        builder.overrideProvider(DraftRepository).useFactory({
          factory: (database: Database) => {
            const real = new DraftRepository(database);
            const lock = real.lockForSend.bind(real);
            real.lockForSend = async (id) => {
              if (armed?.id === id) {
                armed = null;
                // Another connection, committed on its own, as a second person's edit would be.
                await h.t.app.get(PrismaService).client.draft.update({
                  where: { id },
                  data: {
                    body: "Edited behind the send.",
                    version: { increment: 1 },
                  },
                });
              }
              return lock(id);
            };
            return real;
          },
          inject: [Database],
        }),
    });
  }, 90_000);
  afterAll(async () => {
    await h.close();
  });

  it("answers 409 and sends nothing, and the edited text stays a draft", async () => {
    const draft = await h.createDraft();
    h.stub.reset();
    armed = { id: draft.id };
    const res = await h.send(draft.id, { version: 1 });
    expect(res.status, res.text).toBe(409);
    expect(codeOf(res.body)).toBe("CONFLICT");
    expect(h.stub.messages).toHaveLength(0);
    expect(h.stub.connections).toBe(0);
    const row = await h
      .db()
      .draft.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row).toMatchObject({
      status: "DRAFT",
      version: 2,
      body: "Edited behind the send.",
      sentById: null,
    });
  });
});
