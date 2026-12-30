import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import { PayeeDecided } from "./PayeeDecided";
import { PayeeVendorForm } from "./PayeeVendorForm";
import {
  PAYEE_CHANGE_ID,
  PAYEE_FORM_ID,
  PAYEE_OWN_ID,
  payeeStageOf,
  type Payee,
  type PayeeOpened,
} from "./payeeState";
import { ReviewRefusal } from "./ReviewRefusal";
import { PAYEE_CARD_ID } from "./reviewState";
import type { PayeeFormSent } from "./payeeForm";
import { useFocusTo } from "./useFocusTo";
import { usePayeeDecision } from "./usePayeeDecision";

/**
 * What stands, and what a person may do about it. Nothing is asked of our own
 * paper, whose text says so. "Our own" is not offered for a paper that bills
 * Spectra, because the server never takes that answer: it would skip the
 * comparison of a vendor's account. Every answer can be changed until the
 * document is confirmed. Focus always lands on what took the place of the
 * control that was pressed.
 */
export function PayeeAnswer({
  documentId,
  documentVersion,
  payee,
  opened,
  onOpen,
  canDecide,
  confirmed,
  onShow,
}: {
  documentId: string;
  documentVersion: number;
  payee: Payee;
  opened: PayeeOpened;
  onOpen: (opened: PayeeOpened) => void;
  canDecide: boolean;
  confirmed: boolean;
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const focus = useFocusTo();
  const decide = usePayeeDecision(documentId);
  const stage = payeeStageOf(payee);
  const billsUs = payee.suggested === "VENDOR";
  // The customer may be corrected to Spectra while the question is open: then only a vendor is left to pick.
  const over = opened === "ask" && billsUs ? "vendor" : opened;
  const shown = (canDecide ? over : null) ?? stage;
  const formShown = canDecide && shown === "vendor";
  // The form says why its own save was refused, for as long as it is there.
  const refused =
    formShown && decide.refused?.issuer === "VENDOR" ? null : decide.refused;

  const openVendor = () => {
    decide.clearRefusal();
    onOpen("vendor");
    focus(PAYEE_CARD_ID);
  };
  const close = () => {
    decide.clearRefusal();
    onOpen(null);
    focus(PAYEE_CHANGE_ID, PAYEE_CARD_ID);
  };
  const saveVendor = async (values: PayeeFormSent) => {
    try {
      await decide.decideVendor(values, documentVersion);
    } catch (error) {
      // Somebody else's answer can take the form away: then focus goes to the
      // card. A form cannot take focus itself, so one that is still there keeps
      // its own, at the field that was refused.
      focus(PAYEE_FORM_ID, PAYEE_CARD_ID);
      throw error;
    }
  };
  const vendorButton = (words: string) => (
    <Button
      id={PAYEE_CHANGE_ID}
      type="button"
      variant="outline"
      size="sm"
      disabled={decide.busy}
      onClick={openVendor}
      className="pointer-coarse:h-11"
    >
      {words}
    </Button>
  );

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {decide.announcement}
      </p>
      {shown === "decided" ? (
        <PayeeDecided payee={payee} confirmed={confirmed} />
      ) : shown === "ours" ? (
        <>
          <p className="fs-16 font-medium">{t("payee.spectra")}</p>
          <p className="fs-14 text-foreground">{t("payee.ours")}</p>
        </>
      ) : !canDecide ? (
        <p className="fs-14 text-foreground">{t("payee.undecided")}</p>
      ) : shown === "vendor" ? (
        <>
          <p className="fs-16 font-medium">{t("payee.aVendor")}</p>
          {billsUs ? (
            <p className="fs-14 text-foreground">{t("payee.vendorsPaper")}</p>
          ) : null}
          <PayeeVendorForm
            payee={payee}
            onSave={saveVendor}
            onSaved={close}
            onCancel={stage === "vendor" ? undefined : close}
            onShow={onShow}
          />
        </>
      ) : (
        <>
          <p className="fs-14 text-foreground">
            {t(
              stage !== "ask"
                ? "payee.ask.again"
                : payee.suggested === "OWN"
                  ? "payee.ask.picture"
                  : "payee.ask.unknown",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <ProgressButton
              id={PAYEE_OWN_ID}
              type="button"
              variant="outline"
              size="sm"
              progress={decide.busy ? "working" : "idle"}
              onClick={() => {
                void decide.decideOwn(documentVersion).then((saved) => {
                  if (saved) close();
                  else focus(PAYEE_OWN_ID, PAYEE_CARD_ID);
                });
              }}
              className="pointer-coarse:h-11"
            >
              {t("payee.ask.own")}
            </ProgressButton>
            {vendorButton(t("payee.ask.vendor"))}
            {opened === "ask" ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={decide.busy}
                onClick={close}
                className="pointer-coarse:h-11"
              >
                {t("payee.actions.cancel")}
              </Button>
            ) : null}
          </div>
        </>
      )}
      {canDecide && shown === "ours"
        ? vendorButton(t("payee.actions.isVendors"))
        : null}
      {canDecide && shown === "decided" ? (
        <Button
          id={PAYEE_CHANGE_ID}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (billsUs) {
              openVendor();
              return;
            }
            onOpen("ask");
            focus(PAYEE_OWN_ID, PAYEE_CARD_ID);
          }}
          className="pointer-coarse:h-11"
        >
          {t("payee.actions.change")}
        </Button>
      ) : null}
      {refused ? (
        <ReviewRefusal
          refusal={refused.refusal}
          fields={[]}
          warnings={[]}
          id="found-payee-refusal"
        />
      ) : null}
    </>
  );
}
