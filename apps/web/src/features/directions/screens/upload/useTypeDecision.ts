import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  documentsConfirm,
  documentsDecideType,
  documentsReopen,
  getDocumentsFieldsQueryKey,
  getDocumentsReadQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import type {
  DocumentsDecideTypeBody,
  DocumentsFields200,
  DocumentsRead200,
} from "@/lib/api/generated/model";
import { CONFIRMED_HEADING_ID, TYPE_CARD_ID } from "./reviewState";
import { isConflict, refusalOf, type Refusal } from "./refusalCode";

/** The ids that focus is sent to: the card itself, the control a decision leaves behind, and the select. */
export const TYPE_CHANGE_ID = "document-type-change";
export const TYPE_SELECT_ID = "document-type-select";

/**
 * A person's decisions about the type of one document, and the confirming of a
 * document that has no fields to show, over the generated calls. An answer is
 * written into the document and fields the page holds, so that both views
 * agree at once; a conflict asks the server again, because the page is the
 * answer to "what is true now". When the decision started reading the fields
 * of a customer PO, the document is asked for again: its status is now a
 * working one, so the page polls it until the reading rests. One decision is
 * on its way at a time, and a second press while it is pending is dropped.
 */
export function useTypeDecision(
  documentId: string,
  onFocus: (id: string) => void,
) {
  const { t } = useTranslation("directions-intake");
  const client = useQueryClient();
  const readKey = getDocumentsReadQueryKey(documentId);
  const fieldsKey = getDocumentsFieldsQueryKey(documentId);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const decideMutation = useMutation({
    mutationFn: (body: DocumentsDecideTypeBody) =>
      documentsDecideType(documentId, body),
  });
  const documentMutation = useMutation({
    mutationFn: (call: { version: number; reopen: boolean }) =>
      (call.reopen ? documentsReopen : documentsConfirm)(documentId, {
        documentVersion: call.version,
      }),
  });

  const reload = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: readKey }),
      client.invalidateQueries({ queryKey: fieldsKey }),
    ]);

  async function run<T>(
    key: "type" | "document",
    origin: string | null,
    call: () => Promise<T>,
    done: (answer: T) => void | Promise<void>,
  ): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      await done(await call());
      return true;
    } catch (error) {
      setRefusal(refusalOf("document", key, error));
      if (isConflict(error)) await reload();
      if (origin) onFocus(origin);
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const typeName = (type: string) => t(`type.names.${type}`);

  const decide = (body: DocumentsDecideTypeBody, origin: string) =>
    run(
      "type",
      origin,
      () => decideMutation.mutateAsync(body),
      (answer) => {
        const { status, documentVersion, classification } = answer.data;
        client.setQueryData<DocumentsRead200>(readKey, (old) =>
          old
            ? {
                ...old,
                data: { ...old.data, status, documentVersion, classification },
              }
            : old,
        );
        client.setQueryData<DocumentsFields200>(fieldsKey, (old) =>
          old
            ? { ...old, data: { ...old.data, documentVersion, classification } }
            : old,
        );
        // A reading that was started is polled from here; an old one is asked for once.
        void reload();
        const type = classification.decision?.type ?? classification.type;
        setAnnouncement(
          t(
            body.action === "confirm"
              ? "type.card.live.confirmed"
              : "type.card.live.changed",
            { type: typeName(type) },
          ),
        );
      },
    );

  const decideDocument = (reopen: boolean) => {
    const version =
      client.getQueryData<DocumentsRead200>(readKey)?.data.documentVersion;
    if (version === undefined) return Promise.resolve(false);
    return run(
      "document",
      null,
      () => documentMutation.mutateAsync({ version, reopen }),
      async (answer) => {
        const { status, documentVersion } = answer.data;
        client.setQueryData<DocumentsRead200>(readKey, (old) =>
          old
            ? { ...old, data: { ...old.data, status, documentVersion } }
            : old,
        );
        // Focus goes where the page has drawn the new state: the heading of a confirmed one, the card of a reopened one.
        await reload();
        onFocus(reopen ? TYPE_CARD_ID : CONFIRMED_HEADING_ID);
        setAnnouncement(
          t(
            reopen
              ? "found.live.reopenedDocument"
              : "found.live.confirmedDocument",
          ),
        );
      },
    );
  };

  return {
    busy,
    refusal,
    announcement,
    reload: () => {
      setRefusal(null);
      void reload();
    },
    clearRefusal: () => {
      setRefusal(null);
    },
    confirmType: (documentVersion: number) =>
      decide({ action: "confirm", documentVersion }, TYPE_CARD_ID),
    changeType: (
      type: Extract<DocumentsDecideTypeBody, { action: "change" }>["type"],
      documentVersion: number,
    ) => decide({ action: "change", type, documentVersion }, TYPE_SELECT_ID),
    confirmDocument: () => decideDocument(false),
    reopenDocument: () => decideDocument(true),
  };
}
