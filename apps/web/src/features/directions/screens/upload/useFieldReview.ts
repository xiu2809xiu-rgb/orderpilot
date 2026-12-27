import { MADE_OUT_TO_FIELDS } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  documentsConfirm,
  documentsDecideField,
  documentsDecideLine,
  documentsReopen,
  getDocumentPayeeReadQueryKey,
  getDocumentsFieldsQueryKey,
  getDocumentsReadQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import type {
  DocumentsFields200,
  DocumentsFields200Data,
  DocumentsDecideFieldBody,
} from "@/lib/api/generated/model";
import type { FoundField } from "./foundFields";
import { payeeProgressIn } from "./payeeState";
import {
  CONFIRM_DOCUMENT_ID,
  CONFIRMED_HEADING_ID,
  confirmId,
  dropId,
  editId,
  labelOf,
  nextTarget,
  PAYEE_CARD_ID,
  progressOf,
  questionsLeft,
  questionsOf,
  reopenId,
  TYPE_CARD_ID,
  restoreId,
} from "./reviewState";
import { isConflict, refusalOf, type Refusal } from "./refusalCode";

/** How a decision ended, for the form that asked: ok, or the refusal to show at its input. */
export type Outcome = { ok: true } | { ok: false; refusal: Refusal } | null;

/**
 * A person's decisions about the fields of one document, over the generated
 * calls (TanStack Query mutations). A decision patches the list the page holds
 * and moves focus; a decision that cleared reasons on other fields, and every
 * 409, asks the server for the list again, because the list is the answer to
 * "what is true now". Only one decision is on its way at a time: a second press
 * while one is pending is dropped, so a double press sends one request. The
 * typed value goes to the server and nowhere else: it is never logged.
 */
export function useFieldReview(
  documentId: string,
  onFocus: (id: string) => void,
  /** The person has who gets paid open: Confirm the document cannot take focus. */
  payeeOpened: boolean,
) {
  const { t } = useTranslation("directions-intake");
  const client = useQueryClient();
  const fieldsKey = getDocumentsFieldsQueryKey(documentId);
  const inFlight = useRef(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const fieldMutation = useMutation({
    mutationFn: (call: { field: FoundField; body: DocumentsDecideFieldBody }) =>
      documentsDecideField(
        documentId,
        encodeURIComponent(call.field.id),
        call.body,
      ),
  });
  const lineMutation = useMutation({
    mutationFn: (call: {
      lineIndex: number;
      action: "drop" | "restore";
      version: number;
    }) =>
      documentsDecideLine(documentId, call.lineIndex, {
        action: call.action,
        documentVersion: call.version,
      }),
  });
  const confirmMutation = useMutation({
    mutationFn: (call: { version: number; reopen: boolean }) =>
      (call.reopen ? documentsReopen : documentsConfirm)(documentId, {
        documentVersion: call.version,
      }),
  });
  const busy =
    fieldMutation.isPending ||
    lineMutation.isPending ||
    confirmMutation.isPending;

  const current = () =>
    client.getQueryData<DocumentsFields200>(fieldsKey)?.data;
  const patch = (
    change: (data: DocumentsFields200Data) => DocumentsFields200Data,
  ) => {
    client.setQueryData<DocumentsFields200>(fieldsKey, (old) =>
      old ? { ...old, data: change(old.data) } : old,
    );
  };
  const askPayee = () =>
    client.invalidateQueries({
      queryKey: getDocumentPayeeReadQueryKey(documentId),
    });
  const refetch = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: fieldsKey }),
      client.invalidateQueries({
        queryKey: getDocumentsReadQueryKey(documentId),
      }),
      askPayee(),
    ]);
  const questions = ({ classification }: DocumentsFields200Data) =>
    questionsOf(
      classification,
      payeeProgressIn(
        client,
        documentId,
        classification?.decision?.type ?? null,
        payeeOpened,
      ),
    );

  /** Runs one decision: alone, with its refusal kept and its origin refocused when it fails. */
  async function run<T>(
    scope: Refusal["scope"],
    key: string,
    origin: string | null,
    call: () => Promise<T>,
    done: (answer: T) => void,
  ): Promise<Outcome> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setRefusal(null);
    try {
      done(await call());
      return { ok: true };
    } catch (error) {
      const failed = refusalOf(scope, key, error);
      setRefusal(failed);
      if (isConflict(error)) await refetch();
      // A question about the document itself is on its card, not on the button that was pressed.
      if (failed.code === "type_left") onFocus(TYPE_CARD_ID);
      else if (failed.code === "payee_left") onFocus(PAYEE_CARD_ID);
      else if (origin) onFocus(origin);
      return { ok: false, refusal: failed };
    } finally {
      inFlight.current = false;
    }
  }

  const said = (what: string, data = current()) => {
    const left = data
      ? progressOf(data.fields, data.lineStates).left.length +
        questionsLeft(questions(data))
      : 0;
    setAnnouncement(
      `${what} ${left === 0 ? t("found.live.noneLeft") : t("found.live.left", { count: left })}`,
    );
  };

  function decideField(
    field: FoundField,
    body: DocumentsDecideFieldBody,
    origin: string | null,
    finish: (data: DocumentsFields200Data) => void,
    spoken: "confirmed" | "corrected" | "reopened",
  ) {
    return run(
      "field",
      field.id,
      origin,
      () => fieldMutation.mutateAsync({ field, body }),
      (answer) => {
        const { field: decided, documentVersion, cleared } = answer.data;
        patch((data) => ({
          ...data,
          documentVersion,
          fields: data.fields.map((f) => (f.id === decided.id ? decided : f)),
        }));
        const say = () => {
          said(t(`found.live.${spoken}`, { label: labelOf(field, t) }));
        };
        const data = current();
        if (data) finish(data);
        // The next press never waits for these: only the count of what is left does.
        if (cleared.length > 0) void refetch().then(say);
        // Whom it is made out to says whose paper it is.
        else if (MADE_OUT_TO_FIELDS.includes(field.key))
          void askPayee().then(say);
        else say();
      },
    );
  }

  const version = (field: FoundField) => field.review.fieldVersion;

  function decideDocument(reopen: boolean) {
    const data = current();
    if (!data) return Promise.resolve(null);
    return run(
      "document",
      "document",
      reopen ? null : CONFIRM_DOCUMENT_ID,
      () =>
        confirmMutation.mutateAsync({ version: data.documentVersion, reopen }),
      (answer) => {
        const { status, documentVersion, confirmedAt, confirmedById } =
          answer.data;
        patch((now) => ({
          ...now,
          status,
          documentVersion,
          confirmedAt,
          confirmedById,
        }));
        void refetch();
        const after = current();
        if (reopen && after) {
          onFocus(
            nextTarget(after.fields, after.lineStates, null, questions(after)),
          );
        } else {
          onFocus(CONFIRMED_HEADING_ID);
        }
        setAnnouncement(
          t(
            reopen
              ? "found.live.reopenedDocument"
              : "found.live.confirmedDocument",
          ),
        );
      },
    );
  }

  return {
    busy,
    refusal,
    announcement,
    clearRefusal: () => {
      setRefusal(null);
    },
    confirmField: (field: FoundField) =>
      decideField(
        field,
        { action: "confirm", fieldVersion: version(field) },
        confirmId(field),
        (data) => {
          onFocus(
            nextTarget(data.fields, data.lineStates, field, questions(data)),
          );
        },
        "confirmed",
      ),
    /** The form shows its own refusal at its input, and focus stays there or returns to Edit. */
    correctField: (field: FoundField, value: string) =>
      decideField(
        field,
        { action: "correct", fieldVersion: version(field), value },
        null,
        () => undefined,
        "corrected",
      ),
    reopenField: (field: FoundField) =>
      decideField(
        field,
        { action: "reopen", fieldVersion: version(field) },
        reopenId(field),
        () => {
          onFocus(
            field.review.mustBeTyped || field.value === null
              ? editId(field)
              : confirmId(field),
          );
        },
        "reopened",
      ),
    decideLine: (lineIndex: number, action: "drop" | "restore") => {
      const data = current();
      if (!data) return Promise.resolve(null);
      return run(
        "line",
        String(lineIndex),
        action === "drop" ? dropId(lineIndex) : restoreId(lineIndex),
        () =>
          lineMutation.mutateAsync({
            lineIndex,
            action,
            version: data.documentVersion,
          }),
        (answer) => {
          const { dropped, documentVersion, cleared } = answer.data;
          patch((now) => ({
            ...now,
            documentVersion,
            lineStates: now.lineStates.map((s) =>
              s.lineIndex === lineIndex ? { ...s, dropped } : s,
            ),
          }));
          const say = () => {
            said(
              t(dropped ? "found.live.dropped" : "found.live.restored", {
                line: lineIndex + 1,
              }),
            );
          };
          onFocus(dropped ? restoreId(lineIndex) : dropId(lineIndex));
          if (cleared.length > 0) void refetch().then(say);
          else say();
        },
      );
    },
    confirmDocument: () => decideDocument(false),
    reopenDocument: () => decideDocument(true),
  };
}

export type FieldReview = ReturnType<typeof useFieldReview>;
