import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "@/components/common";
import { isSameViewer, useMountViewer } from "@/components/form";
import { orderHref } from "@/features/directions/screens/home/homeLinks";
import { markConfirmedFocus } from "@/features/directions/screens/order/versions/confirmedFocus";
import { getOrdersOneQueryKey } from "@/lib/api/generated/endpoints/orders/orders";
import { draftKey as storedUnder, removeDraft } from "@/lib/draft-store";
import type { Translate } from "@/lib/translate";
import type { OrderForm } from "./orderFormValues";
import { confirmRevision } from "./revisionCalls";
import type { RevisionFailure } from "./revisionFailure";
import type { Run } from "./revisionRun";

/** Tells somebody who has gone on to another page, where no panel can, that it did not work. */
function tellFailed(
  t: Translate,
  failure: RevisionFailure,
  n: number,
  orderNo: string,
): void {
  const unknown = failure.kind === "unknown";
  toast.failed(
    unknown
      ? t("form.revision.unknownTitle")
      : t("form.revision.notSaved", { n, orderNo }),
    {
      description: unknown
        ? t("form.revision.unknownBody", { next: n })
        : failure.message,
      action: {
        label: t("form.notices.duplicateOpen", { orderNo }),
        to: orderHref(orderNo),
      },
    },
  );
}

/**
 * Pressing Confirm: sends the body that was previewed with the number it was
 * compared with, and on success ends the form's life: a toast, the form made clean
 * (which drops the typed draft), the order written to the cache, and a move to
 * the order's Versions tab. A second press while one is in flight does nothing,
 * and neither does one after someone else has signed in over the page.
 *
 * The answer may come when the page is gone or somebody else sits at it. Whoever
 * went on to another page stays there and is told how it ended. Somebody else
 * gets nothing of it: the order in it is as the first person may see it.
 *
 * The order route's cache entry is the whole envelope, so the order is written as
 * `{ data }`: the route reads `data.captureState` and would crash on a bare order.
 */
export function useConfirmRevision(options: {
  form: OrderForm;
  run: Run | null;
  setRun: Dispatch<SetStateAction<Run | null>>;
  /** Moved on by a confirmation, so an older preview's late answer is ignored. */
  latest: RefObject<number>;
  /** Held while the form is written or reset by the panel, which is not an edit. */
  writing: RefObject<boolean>;
  /** Where the form keeps what was typed. */
  draftKey: string;
}): () => void {
  const { form, run, setRun, latest, writing, draftKey } = options;
  const { t } = useTranslation("orders");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mountViewer = useMountViewer();
  const inFlight = useRef(false);
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  const confirm = useCallback(async () => {
    if (run?.phase.kind !== "ready" || inFlight.current) return;
    // Checked at the press, as the other writes of the kit check it: the panel
    // sits outside the bar, so the bar's own check does not reach it.
    if (!isSameViewer(mountViewer)) return;
    const { data } = run.phase;
    const { orderNo } = run.of;
    inFlight.current = true;
    latest.current += 1;
    setRun({ ...run, phase: { kind: "confirming", data } });
    const result = await confirmRevision(
      orderNo,
      run.body,
      data.fromPoVersionNo,
    );
    inFlight.current = false;
    const sameViewer = isSameViewer(mountViewer);
    if (!result.ok) {
      const { failure } = result;
      setRun((current) =>
        current && sameViewer
          ? { ...current, phase: { kind: "ready", data, failure } }
          : null,
      );
      if (sameViewer && !onScreen.current) {
        tellFailed(t, failure, data.toPoVersionNo, orderNo);
      }
      // The PO version may be saved after all, or the order has moved on: the
      // order is read again, so the facts the panel states are the new ones.
      if (failure.kind === "unknown" || failure.kind === "stale") {
        void queryClient.invalidateQueries({
          queryKey: getOrdersOneQueryKey(orderNo),
        });
      }
      return;
    }
    // It is saved, so it never comes back as something typed and not saved.
    if (mountViewer !== undefined) {
      removeDraft(storedUnder(mountViewer, draftKey));
    }
    if (!sameViewer) {
      setRun(null);
      return;
    }
    const here = onScreen.current;
    // In this order, and nothing sets state after the navigation.
    if (here) markConfirmedFocus(orderNo);
    toast.done(
      t("form.revision.done", { n: result.answer.poVersionNo, orderNo }),
    );
    // The panel stays in its confirming state, with its form locked, until the
    // route has changed: the reset below would otherwise take the notice and the
    // panel away and bring the Save bar back on a blank form.
    setRun((current) => (current ? { ...current, saved: true } : null));
    writing.current = true;
    try {
      // The typed values become the clean state, as a saved form's do, so that
      // nothing asks about them on the way out. A blank reset would draw an
      // empty form for the moment the next page takes to load, and the next New
      // order is blank anyway.
      form.reset(form.getValues());
    } finally {
      writing.current = false;
    }
    queryClient.setQueryData(getOrdersOneQueryKey(orderNo), {
      data: result.answer.order,
    });
    // Dropped, not only marked stale: a list read at the old number would be
    // drawn at once, saying that the order has one PO version, until its
    // refetch landed. The tab reads them again from nothing.
    const versionsPath = `/api/v1/orders/${orderNo}/po-versions`;
    queryClient.removeQueries({
      predicate: ({ queryKey }) =>
        typeof queryKey[0] === "string" && queryKey[0].startsWith(versionsPath),
    });
    void queryClient.invalidateQueries();
    if (here) {
      void navigate(`${orderHref(orderNo)}?tab=versions`, { replace: true });
    }
  }, [
    draftKey,
    form,
    latest,
    mountViewer,
    navigate,
    queryClient,
    run,
    setRun,
    t,
    writing,
  ]);
  return () => {
    void confirm();
  };
}
