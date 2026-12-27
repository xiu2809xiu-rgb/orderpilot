import { useTranslation } from "react-i18next";
import { ErrorPanel, LoadingState } from "@/components/common";
import { PayeeAnswer } from "./PayeeAnswer";
import type { Payee, PayeeOpened } from "./payeeState";
import { PAYEE_CARD_ID } from "./reviewState";
import { useFocusTo } from "./useFocusTo";

/**
 * The question on its page: as the server was asked for it, and what the person
 * has open over the answer that stands. The page keeps the second, because
 * Confirm the document waits for it.
 */
export interface PayeeQuestion {
  readonly query: {
    readonly data: { readonly data: Payee } | undefined;
    readonly error: unknown;
    readonly isError: boolean;
    readonly refetch: () => Promise<unknown>;
  };
  readonly opened: PayeeOpened;
  readonly onOpen: (opened: PayeeOpened) => void;
}

/**
 * Who a proforma invoice asks to be paid (ADR 0113). Our own asks a customer to
 * pay Spectra. A vendor's asks Spectra to pay the vendor: a person picks the
 * vendor by its number and says into which account, and the server compares that
 * with the account on record. The card is drawn for that one kind of document
 * only. A question that could not be asked is said here, with Try again, and
 * leaves the rest of the review as it is.
 */
export function PayeeCard({
  documentId,
  documentVersion,
  question: { query, opened, onOpen },
  canDecide,
  confirmed,
  onShow,
}: {
  documentId: string;
  documentVersion: number;
  question: PayeeQuestion;
  /** The person may decide (Support) and the document is waiting for review. */
  canDecide: boolean;
  confirmed: boolean;
  /** Turns the page to where something is printed. Absent for a file that draws no page. */
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const focus = useFocusTo();
  const payee = query.data?.data;
  return (
    <section
      id={PAYEE_CARD_ID}
      tabIndex={-1}
      aria-labelledby={`${PAYEE_CARD_ID}-heading`}
      className="flex flex-col items-start gap-2 rounded-lg border border-border p-3 outline-none"
    >
      <h3
        id={`${PAYEE_CARD_ID}-heading`}
        className="fs-14 text-muted-foreground"
      >
        {t("payee.heading")}
      </h3>
      {payee ? (
        <PayeeAnswer
          documentId={documentId}
          documentVersion={documentVersion}
          payee={payee}
          opened={opened}
          onOpen={onOpen}
          canDecide={canDecide}
          confirmed={confirmed}
          onShow={onShow}
        />
      ) : (
        <div className="w-full">
          {query.isError ? (
            <ErrorPanel
              error={query.error}
              onRetry={() => {
                void query.refetch().then(() => {
                  focus(PAYEE_CARD_ID);
                });
              }}
            />
          ) : (
            <LoadingState lines={2} />
          )}
        </div>
      )}
    </section>
  );
}
