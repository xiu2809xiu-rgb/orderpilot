import { Crosshair } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ReadableDocumentType } from "@orderpilot/shared";
import { ConfidenceBadge } from "@/components/common/ConfidenceBadge";
import { Button } from "@/components/ui/button";
import { ReviewRefusal } from "./ReviewRefusal";
import { effectiveType, type Classification } from "./reviewTypes";
import { TypeCardState } from "./TypeCardState";
import { TypeChange } from "./TypeChange";
import { TYPE_CARD_ID } from "./reviewState";
import {
  TYPE_CHANGE_ID,
  TYPE_SELECT_ID,
  useTakeTypeHandoff,
  useTypeDecision,
} from "./useTypeDecision";

/**
 * The type of the document, as a draft until a person decides it: what the AI
 * read, how sure it is (always "Requires approval" until decided), why it is
 * unsure, who read it, and where on the page the words it read it from are.
 * A person who may decide, while the document is in review, gets Confirm type
 * and Change type; a type read from text a person may not see cannot be
 * confirmed, so the choice is shown at once. A decision never overwrites what
 * the AI read: the card says both. The result of each press is said in a
 * polite region of its own.
 */
export function DocumentTypeCard({
  documentId,
  documentVersion,
  classification,
  canDecide,
  fieldsMissing,
  readAs,
  notAPo,
  onShow,
}: {
  documentId: string;
  documentVersion: number;
  classification: Classification;
  /** The person may decide (Support) and the document is waiting for review. */
  canDecide: boolean;
  /** No fields are stored: a change to a kind that is read starts reading them. */
  fieldsMissing: boolean;
  /** The type the stored fields were read as, or null while none are stored. */
  readAs: ReadableDocumentType | null;
  /** The fields reader said the document does not look like a PO. */
  notAPo: boolean;
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const [focusTo, setFocusTo] = useState<{ id: string; n: number } | null>(
    null,
  );
  const ask = (id: string) => {
    setFocusTo((before) => ({ id, n: (before?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (focusTo) globalThis.document.getElementById(focusTo.id)?.focus();
  }, [focusTo]);
  const decide = useTypeDecision(documentId, ask);
  useTakeTypeHandoff(documentId, decide.say);
  const [choosing, setChoosing] = useState(false);
  const { decision } = classification;
  const selecting =
    canDecide && (choosing || (classification.mustBeChosen && !decision));
  const shown = effectiveType(classification);
  // With nothing decided and no way to confirm, there is nothing to go back to.
  const canCancel = !(classification.mustBeChosen && !decision);

  return (
    <section
      id={TYPE_CARD_ID}
      tabIndex={-1}
      aria-labelledby={`${TYPE_CARD_ID}-heading`}
      className="flex flex-col items-start gap-2 rounded-lg border border-border p-3 outline-none"
    >
      <p role="status" aria-live="polite" className="sr-only">
        {decide.announcement}
      </p>
      <h3
        id={`${TYPE_CARD_ID}-heading`}
        className="fs-14 text-muted-foreground"
      >
        {t("type.card.heading")}
      </h3>
      <p className="fs-16 font-medium">{t(`type.names.${shown}`)}</p>
      <ConfidenceBadge
        confidence={classification.confidence}
        approved={decision !== null}
      />
      <TypeCardState classification={classification} notAPo={notAPo} />
      {classification.page !== null && onShow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onShow(
              classification.page ?? 1,
              classification.segmentIds[0] ?? null,
            );
          }}
          className="pointer-coarse:h-11"
        >
          <Crosshair aria-hidden="true" />
          {t("type.card.showOnPage")}
        </Button>
      ) : null}
      {canDecide ? (
        selecting ? (
          <>
            {classification.mustBeChosen && !decision ? (
              <p className="fs-14 text-foreground">
                {t("type.card.mustChoose")}
              </p>
            ) : null}
            <TypeChange
              standing={decision?.type ?? null}
              startsReading={fieldsMissing}
              readAs={readAs}
              busy={decide.busy}
              onSave={(type) => {
                void decide.changeType(type, documentVersion).then((ok) => {
                  if (!ok) return;
                  setChoosing(false);
                  ask(TYPE_CHANGE_ID);
                });
              }}
              onCancel={
                canCancel
                  ? () => {
                      decide.clearRefusal();
                      setChoosing(false);
                      ask(TYPE_CHANGE_ID);
                    }
                  : undefined
              }
            />
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            {decision ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={decide.busy}
                onClick={() => {
                  void decide.confirmType(documentVersion).then((ok) => {
                    if (ok) ask(TYPE_CHANGE_ID);
                  });
                }}
                className="pointer-coarse:h-11"
              >
                {t("type.actions.confirm")}
              </Button>
            )}
            <Button
              id={TYPE_CHANGE_ID}
              type="button"
              variant="outline"
              size="sm"
              disabled={decide.busy}
              onClick={() => {
                setChoosing(true);
                ask(TYPE_SELECT_ID);
              }}
              className="pointer-coarse:h-11"
            >
              {t("type.actions.change")}
            </Button>
          </div>
        )
      ) : null}
      {decide.refusal ? (
        <div className="flex flex-col items-start gap-2">
          <ReviewRefusal
            refusal={decide.refusal}
            fields={[]}
            warnings={[]}
            id="found-type-refusal"
          />
          {decide.refusal.code === "stale" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={decide.reload}
              className="pointer-coarse:h-11"
            >
              {t("type.actions.reload")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
