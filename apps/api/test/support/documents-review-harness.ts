import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DOCUMENT_FIELD_KINDS,
  documentConfirmPath,
  documentFieldReviewPath,
  documentFieldsPath,
  documentFieldsResponseSchema,
  documentReopenPath,
  documentTypePath,
  documentViewResponseSchema,
  type DocumentFoundField,
  type DocumentStatus,
  type DocumentValueKind,
  type Role,
} from "@orderpilot/shared";
import { expect, vi } from "vitest";
import { call, demoSignIn, type Browser } from "./auth.js";
import { getDocument, postDocument } from "./documents.js";
import type { TestApp } from "./test-app.js";

// The steps that bring a demo PO to CONFIRMED, for a test that starts after
// the review: upload, wait for the read, decide what needs a person, confirm.
// Synthetic data only (apps/web/public/demo-documents, read by the Mock AI).

const FILE_NAME = "private-customer-name-4412.pdf";

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

/** A value of each kind that is accepted: what a person types for a field that has none. */
const TYPED_BY_KIND: Readonly<Record<DocumentValueKind, string>> = {
  text: "Typed text",
  address: "1 Test Road, Testport",
  date: "2026-03-05",
  money: "10.00",
  quantity: "5",
  currency: "USD",
};

export function documentsHarness(t: () => TestApp) {
  const postConfirm = (b: Browser, id: string, documentVersion: number) =>
    call(t(), b, "post", documentConfirmPath(id), {
      csrf: true,
      body: { documentVersion },
    });
  const postReopen = (b: Browser, id: string, documentVersion: number) =>
    call(t(), b, "post", documentReopenPath(id), {
      csrf: true,
      body: { documentVersion },
    });

  async function waitFor(b: Browser, id: string, statuses: DocumentStatus[]) {
    return vi.waitFor(
      async () => {
        const res = await getDocument(t(), b, id);
        expect(res.status).toBe(200);
        const current = documentViewResponseSchema.parse(res.body).data;
        expect(statuses).toContain(current.status);
        return current;
      },
      { timeout: 25_000, interval: 150 },
    );
  }

  /** A new visitor who has just sent a PO. */
  async function sent(file: string, role: Role = "SUPPORT") {
    const browser = await demoSignIn(t(), role);
    const res = await postDocument(t(), browser, demoPdf(file), {
      attested: true,
      fileName: FILE_NAME,
    });
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    return { browser, id };
  }

  /** A new visitor with a PO read and waiting for review. */
  async function fresh(file: string, role: Role = "SUPPORT") {
    const visitor = await sent(file, role);
    await waitFor(visitor.browser, visitor.id, ["NEEDS_REVIEW"]);
    return visitor;
  }

  async function fieldsOf(b: Browser, id: string) {
    const res = await call(t(), b, "get", documentFieldsPath(id));
    expect(res.status).toBe(200);
    return documentFieldsResponseSchema.parse(res.body).data;
  }

  const needsPerson = (f: DocumentFoundField) =>
    f.review.status === "PENDING" &&
    (f.uncertain || f.required || f.review.mustBeTyped || f.value === null);

  /** Confirms what can be confirmed and types a value where it cannot, then decides the type if it is still a draft. */
  async function decideWhatNeedsAPerson(b: Browser, id: string) {
    const data = await fieldsOf(b, id);
    for (const f of data.fields.filter(needsPerson)) {
      const confirmable = f.value !== null && !f.review.mustBeTyped;
      const res = await call(t(), b, "put", documentFieldReviewPath(id, f.id), {
        csrf: true,
        body: confirmable
          ? { action: "confirm", fieldVersion: f.review.fieldVersion }
          : {
              action: "correct",
              fieldVersion: f.review.fieldVersion,
              value: TYPED_BY_KIND[DOCUMENT_FIELD_KINDS[f.key]],
            },
      });
      expect(res.status, `${f.id}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    const after = await fieldsOf(b, id);
    const type = after.classification;
    if (type?.decision === null) {
      const res = await call(t(), b, "put", documentTypePath(id), {
        csrf: true,
        body: type.mustBeChosen
          ? {
              action: "change",
              type: type.type,
              documentVersion: after.documentVersion,
            }
          : { action: "confirm", documentVersion: after.documentVersion },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
  }

  return {
    postConfirm,
    postReopen,
    sent,
    waitFor,
    fresh,
    fieldsOf,
    decideWhatNeedsAPerson,
  };
}
