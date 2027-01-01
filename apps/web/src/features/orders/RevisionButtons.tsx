import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import type { RevisionPhase } from "./revisionRun";

const WRAP = "max-sm:w-full pointer-coarse:min-h-11";

/**
 * The panel's buttons, and at most one of them filled. Confirm is the one while
 * the differences are shown; after a stale answer it is Compare again, and after
 * a closed one it is Open, because those are what the person can do next.
 * Confirm stays after a refusal that may be transient, such as one by the order
 * flow, and is gone after an answer that makes it pointless.
 */
export function RevisionButtons({
  orderNo,
  phase,
  next,
  closeLabel,
  onClose,
  onConfirm,
  onCompareAgain,
}: {
  orderNo: string;
  phase: RevisionPhase;
  next: number | null;
  closeLabel: string;
  onClose: () => void;
  onConfirm: () => void;
  onCompareAgain: () => void;
}) {
  const { t } = useTranslation("orders");
  const busy = phase.kind === "confirming";
  const failure =
    phase.kind === "previewFailed"
      ? phase.failure.kind
      : phase.kind === "ready"
        ? (phase.failure?.kind ?? null)
        : null;
  const open = (primary: boolean) => (
    <Button asChild variant={primary ? "default" : "outline"} className={WRAP}>
      <Link to={`/orders/${orderNo}`}>
        {t("form.notices.duplicateOpen", { orderNo })}
      </Link>
    </Button>
  );
  const again = (primary: boolean) => (
    <Button
      type="button"
      variant={primary ? "default" : "outline"}
      className={WRAP}
      onClick={onCompareAgain}
    >
      {t(
        phase.kind === "previewFailed"
          ? "form.revision.tryAgain"
          : "form.revision.compareAgain",
      )}
    </Button>
  );
  const confirm = (
    <ProgressButton
      type="button"
      className={WRAP}
      progress={busy ? "working" : "idle"}
      onClick={onConfirm}
    >
      {t("form.revision.confirm", { next })}
    </ProgressButton>
  );
  let before;
  if (phase.kind === "previewFailed") {
    before = failure === "closed" ? open(true) : again(false);
  } else if (phase.kind === "identical") {
    before = open(false);
  } else if (phase.kind === "ready" || phase.kind === "confirming") {
    if (failure === "stale") before = again(true);
    else if (failure === "closed") before = open(true);
    else if (failure === "unknown") {
      before = (
        <>
          {again(false)}
          {open(false)}
        </>
      );
    } else {
      before = (
        <>
          {confirm}
          {failure === "refused" || failure === "failed" ? open(false) : null}
        </>
      );
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-s2">
      {before}
      <Button
        type="button"
        variant="outline"
        className={WRAP}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) onClose();
        }}
      >
        {closeLabel}
      </Button>
    </div>
  );
}
