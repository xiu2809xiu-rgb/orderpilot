import type { OrderStockCheck } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorPanel, ProgressButton, toast } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  workflowsCheckStock,
  workflowsUndoStockCheck,
} from "@/lib/api/generated/endpoints/workflows/workflows";
import { onThePage } from "@/lib/onThePage";
import { useSessionStore } from "@/stores/session";
import { CancelOrderDialog } from "./CancelOrderDialog";
import { StockCheckLines } from "./StockCheckLines";

/**
 * The product manager's stock check (#251, point 4): the order's lines beside
 * the stock available, one question and two answers. The answer moves the
 * order at once, so the toast offers Undo while nothing has followed it. The
 * server refuses anyone else; every other role reads where the check stands.
 * While the short-stock hold alone keeps the order, Support may cancel it.
 */
export function StockCheckPanel({
  orderNo,
  check,
  onCancelled,
}: {
  orderNo: string;
  check: OrderStockCheck;
  /** Support cancelled the order: this card goes, so the page takes focus. */
  onCancelled: () => void;
}) {
  const { t } = useTranslation("workflows");
  const role = useSessionStore((state) => state.session?.user.role);
  const queryClient = useQueryClient();
  const answered = useRef<HTMLParagraphElement>(null);
  const [justAnswered, setJustAnswered] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const answer = useMutation({
    mutationFn: (stockCoversOrder: boolean) =>
      workflowsCheckStock(orderNo, { stockCoversOrder }),
    onSuccess: async (_, stockCoversOrder) => {
      await queryClient.invalidateQueries();
      // Our own state is drawn at once, so without this wait the old question
      // would stand there for a moment more, with both buttons at rest.
      await onThePage();
      setJustAnswered(true);
      toast.done(
        t(
          stockCoversOrder
            ? "stockCheck.toast.covered"
            : "stockCheck.toast.short",
          {
            orderNo,
          },
        ),
        {
          undo: async () => {
            await workflowsUndoStockCheck(orderNo);
            await queryClient.invalidateQueries();
          },
        },
      );
    },
    onError: () => toast.failed(t("stockCheck.toast.failed")),
  });

  // The buttons go once the answer is in, so focus moves to what replaced them.
  useEffect(() => {
    if (justAnswered && check.stockCoversOrder !== null) {
      answered.current?.focus();
      setJustAnswered(false);
    }
  }, [justAnswered, check.stockCoversOrder]);

  /** The pressed answer shows that it works, and the other one waits. */
  const answerButton = (stockCoversOrder: boolean) => {
    const working = answer.isPending && answer.variables === stockCoversOrder;
    return (
      <ProgressButton
        type="button"
        variant="outline"
        size="lg"
        className="min-h-11"
        progress={working ? "working" : "idle"}
        disabled={answer.isPending && !working}
        onClick={() => {
          answer.mutate(stockCoversOrder);
        }}
      >
        {t(stockCoversOrder ? "stockCheck.yes" : "stockCheck.no")}
      </ProgressButton>
    );
  };
  const open = check.stockCoversOrder === null;
  const mayAnswer = role === "PRODUCT_MANAGER";
  return (
    <div className="space-y-s3">
      <StockCheckLines lines={check.lines} />
      {open ? (
        mayAnswer ? (
          <fieldset className="space-y-s2">
            <legend className="font-medium">{t("stockCheck.question")}</legend>
            {answer.isError ? (
              <ErrorPanel
                error={answer.error}
                onRetry={() => {
                  answer.reset();
                  void queryClient.invalidateQueries();
                }}
              />
            ) : null}
            <div className="flex flex-wrap gap-2">
              {answerButton(true)}
              {answerButton(false)}
            </div>
          </fieldset>
        ) : (
          <p role="status" className="text-muted-foreground">
            {t("stockCheck.waiting")}
          </p>
        )
      ) : (
        <p
          ref={answered}
          tabIndex={-1}
          role="status"
          className="outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t(
            check.stockCoversOrder ? "stockCheck.covered" : "stockCheck.short",
          )}
        </p>
      )}
      {role === "SUPPORT" && check.cancellable ? (
        <div className="space-y-s2">
          <p className="text-sm text-muted-foreground">{t("cancel.when")}</p>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="min-h-11"
            onClick={() => {
              setCancelling(true);
            }}
          >
            {t("cancel.start")}
          </Button>
          {cancelling ? (
            <CancelOrderDialog
              orderNo={orderNo}
              onOpenChange={setCancelling}
              onCancelled={onCancelled}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
