import {
  notifyManager,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  documentPayeeDecide,
  getDocumentPayeeReadQueryKey,
  getDocumentsFieldsQueryKey,
  getDocumentsReadQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import type {
  DocumentPayeeDecideBody,
  DocumentPayeeRead200,
  DocumentsFields200,
  DocumentsRead200,
} from "@/lib/api/generated/model";
import { payeeBodyOf, wordedRefusal, type PayeeFormSent } from "./payeeForm";
import type { Payee } from "./payeeState";
import { checkWords } from "./payeeWords";
import { isConflict, refusalOf, type Refusal } from "./refusalCode";

/** What is written into the cache reaches the page in a later task: this waits for it. */
const onThePage = () =>
  new Promise<void>((resolve) => {
    notifyManager.schedule(resolve);
  });

/**
 * A person's answer to "who gets paid", over the generated calls. The answer is
 * written into everything the page holds of the document, because its version
 * moved; when the server judged something this page shows differently, all of it
 * is asked for again. A typed bank detail goes to the server and nowhere else:
 * it is not kept here, not logged, and does not come back.
 */
export function usePayeeDecision(documentId: string) {
  const { t } = useTranslation("directions-intake");
  const client = useQueryClient();
  const payeeKey = getDocumentPayeeReadQueryKey(documentId);
  const readKey = getDocumentsReadQueryKey(documentId);
  const fieldsKey = getDocumentsFieldsQueryKey(documentId);
  const inFlight = useRef(false);
  /** The answer that was refused last, and why. */
  const [refused, setRefused] = useState<{
    issuer: DocumentPayeeDecideBody["issuer"];
    refusal: Refusal;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const { mutateAsync, isPending, reset } = useMutation({
    mutationFn: (body: DocumentPayeeDecideBody) =>
      documentPayeeDecide(documentId, body),
    // With `reset` below: a typed number does not stay in the library's memory once it was answered.
    gcTime: 0,
  });

  const keep = (answer: DocumentPayeeRead200) => {
    const { documentVersion } = answer.data;
    client.setQueryData<DocumentPayeeRead200>(payeeKey, answer);
    client.setQueryData<DocumentsRead200>(readKey, (old) =>
      old ? { ...old, data: { ...old.data, documentVersion } } : old,
    );
    client.setQueryData<DocumentsFields200>(fieldsKey, (old) =>
      old ? { ...old, data: { ...old.data, documentVersion } } : old,
    );
  };

  const saidOf = ({ decision, check }: Payee) => {
    const saved = t("payee.live.saved", {
      name: decision?.vendorName ?? t("payee.spectra"),
    });
    return check === null ? saved : `${saved} ${checkWords(check, t)}`;
  };

  async function decide(body: DocumentPayeeDecideBody): Promise<void> {
    setRefused(null);
    try {
      const answer = await mutateAsync(body);
      keep(answer);
      setAnnouncement(saidOf(answer.data));
    } catch (error) {
      const refusal = refusalOf("document", "payee", error);
      setRefused({ issuer: body.issuer, refusal });
      if (refusal.code !== null || isConflict(error)) {
        await Promise.all(
          [payeeKey, readKey, fieldsKey].map((queryKey) =>
            client.invalidateQueries({ queryKey }),
          ),
        );
      }
      throw error;
    } finally {
      reset();
      // The card moves focus next, to a control that this answer draws.
      await onThePage();
    }
  }

  return {
    busy: isPending,
    refused,
    announcement,
    clearRefusal: () => {
      setRefused(null);
    },
    /** Our own paper: true once it is saved. The card says a refusal. */
    decideOwn: async (documentVersion: number): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      try {
        await decide({ issuer: "OWN", documentVersion });
        return true;
      } catch {
        return false;
      } finally {
        inFlight.current = false;
      }
    },
    /** A vendor's. It throws a refusal in words, for the form to show at its fields. */
    decideVendor: async (
      values: PayeeFormSent,
      documentVersion: number,
    ): Promise<void> => {
      try {
        await decide(payeeBodyOf(values, documentVersion));
      } catch (error) {
        throw wordedRefusal(error, t);
      }
    },
  };
}
