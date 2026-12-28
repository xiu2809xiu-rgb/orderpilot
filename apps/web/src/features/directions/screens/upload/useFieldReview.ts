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
import { onThePage } from "@/lib/onThePage";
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
  REOPEN_DOCUMENT_ID,
  reopenId,
  TYPE_CARD_ID,
  restoreId,
  saveId,
  type Running,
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
  const [running, setRunning] = useState<Running>(null);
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

  /**
   * Runs one decision, alone. `pressed` is the button that shows it, and `done`
   * writes the answer down and names what takes focus next. A refusal is kept,
   * and focus goes back to `origin`.
   */
  async function run<T>(
    scope: Refusal["scope"],
    key: string,
    pressed: string,
    origin: string | null,
    call: () => Promise<T>,
    done: (answer: T) => string | null,
  ): Promise<Outcome> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setRefusal(null);
    setRunning(pressed);
    let focus: string | null;
    let outcome: Outcome;
    try {
      focus = done(await call());
      outcome = { ok: true };
    } catch (error) {
      const failed = refusalOf(scope, key, error);
      setRefusal(failed);
      if (isConflict(error)) await refetch();
      // A question about the document itself is on its card, not on the button that was pressed.
      if (failed.code === "type_left") focus = TYPE_CARD_ID;
      else if (failed.code === "payee_left") focus = PAYEE_CARD_ID;
      else focus = origin;
      outcome = { ok: false, refusal: failed };
    }
    // The ring stays until the page shows the answer. Then the other buttons can
    // be used again, and only a button that can be used takes focus.
    await onThePage();
    inFlight.current = false;
    setRunning(null);
    if (focus) onFocus(focus);
    return outcome;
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
    pressed: string,
    origin: string | null,
    next: (data: DocumentsFields200Data) => string | null,
    spoken: "confirmed" | "corrected" | "reopened",
  ) {
    return run(
      "field",
      field.id,
      pressed,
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
        // The next press never waits for these: only the count of what is left does.
        if (cleared.length > 0) void refetch().then(say);
        // Whom it is made out to says whose paper it is.
        else if (MADE_OUT_TO_FIELDS.includes(field.key))
          void askPayee().then(say);
        else say();
        const data = current();
        return data ? next(data) : null;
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
      reopen ? REOPEN_DOCUMENT_ID : CONFIRM_DOCUMENT_ID,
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
        setAnnouncement(
          t(
            reopen
              ? "found.live.reopenedDocument"
              : "found.live.confirmedDocument",
          ),
        );
        const after = current();
        return reopen && after
          ? nextTarget(after.fields, after.lineStates, null, questions(after))
          : CONFIRMED_HEADING_ID;
      },
    );
  }

  return {
    running,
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
        confirmId(field),
        (data) =>
          nextTarget(data.fields, data.lineStates, field, questions(data)),
        "confirmed",
      ),
    /** The form shows its own refusal at its input, and focus stays there or returns to Edit. */
    correctField: (field: FoundField, value: string) =>
      decideField(
        field,
        { action: "correct", fieldVersion: version(field), value },
        saveId(field),
        null,
        () => null,
        "corrected",
      ),
    reopenField: (field: FoundField) =>
      decideField(
        field,
        { action: "reopen", fieldVersion: version(field) },
        reopenId(field),
        reopenId(field),
        () =>
          field.review.mustBeTyped || field.value === null
            ? editId(field)
            : confirmId(field),
        "reopened",
      ),
    decideLine: (lineIndex: number, action: "drop" | "restore") => {
      const data = current();
      if (!data) return Promise.resolve(null);
      const pressed =
        action === "drop" ? dropId(lineIndex) : restoreId(lineIndex);
      return run(
        "line",
        String(lineIndex),
        pressed,
        pressed,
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
          if (cleared.length > 0) void refetch().then(say);
          else say();
          return dropped ? restoreId(lineIndex) : dropId(lineIndex);
        },
      );
    },
    confirmDocument: () => decideDocument(false),
    reopenDocument: () => decideDocument(true),
  };
}

export type FieldReview = ReturnType<typeof useFieldReview>;
