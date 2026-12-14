import type { OrderStockCheck } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorPanel, toast } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  workflowsCheckStock,
  workflowsUndoStockCheck,
} from "@/lib/api/generated/endpoints/workflows/workflows";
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

  const open = check.stockCoversOrder === null;
  const mayAnswer = role === "PRODUCT_MANAGER";
  return (
    <div className="space-y-s3">
      <StockCheckLines lines={check.lines} />
      {open ? (
        mayAnswer ? (
          <fieldset className="space-y-s2" disabled={answer.isPending}>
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
            <div className="flex flex-wrap gap-2" aria-busy={answer.isPending}>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11"
                onClick={() => {
                  answer.mutate(true);
                }}
              >
                {t("stockCheck.yes")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-11"
                onClick={() => {
                  answer.mutate(false);
                }}
              >
                {t("stockCheck.no")}
              </Button>
            </div>
            {answer.isPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t("stockCheck.sending")}
              </p>
            ) : null}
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
