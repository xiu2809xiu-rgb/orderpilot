import type { AuditPackScope } from "@orderpilot/shared";
import { Download } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { ErrorPanel } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuditPacksContents } from "@/lib/api/generated/endpoints/audit-packs/audit-packs";
import { useRestoreFocus } from "@/lib/useRestoreFocus";
import { PackContents } from "./PackContents";
import { makePack, usePackRun } from "./packRun";
import { ScopeFields } from "./ScopeFields";
import { NOTHING_CHOSEN, scopeOf, type ScopeChoice } from "./scopeChoice";

/** What a pack is about when the page it is asked from says so, with the name people know it by. */
export interface PackSubject {
  scope: AuditPackScope;
  name: string;
}

/**
 * An audit pack: the papers of a month, a customer, a vendor or an order in one
 * file (P-94). It says what the pack would hold before anybody takes it. A page
 * about one record has chosen already, so it asks nothing there. Download closes
 * the dialog: the corner of the page says how far it is, wherever the person
 * goes next.
 */
export function AuditPackDialog({
  subject,
  onClose,
}: {
  subject: PackSubject | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("audit-packs");
  const { t: tc } = useTranslation("common");
  const focus = useRestoreFocus();
  const form = useForm<ScopeChoice>({ defaultValues: NOTHING_CHOSEN });
  const chosen = useWatch({ control: form.control, compute: scopeOf });
  const scope = subject?.scope ?? chosen;
  const query = useAuditPacksContents(scope ?? { kind: "month", value: "" }, {
    query: { enabled: scope !== null, staleTime: 0 },
  });
  const contents = query.data?.data;
  const running = usePackRun((state) => state.running);
  const ready = contents?.state === "ready" && !running;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md" {...focus}>
        <DialogHeader className="text-left">
          <DialogTitle>
            {subject
              ? t("dialog.titleOf", { name: subject.name })
              : t("dialog.title")}
          </DialogTitle>
          <DialogDescription>{t("dialog.about")}</DialogDescription>
        </DialogHeader>
        {subject ? null : <ScopeFields form={form} />}
        {/* As high as what usually comes, so that the buttons stay where they are. */}
        <div className="min-h-16">
          {scope === null ? null : query.isError ? (
            <ErrorPanel
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : contents ? (
            <PackContents contents={contents} />
          ) : (
            <div role="status" className="flex flex-col gap-2">
              <span className="sr-only">{t("contents.looking")}</span>
              <Skeleton aria-hidden="true" className="h-7 w-56" />
              <Skeleton aria-hidden="true" className="h-5 w-40" />
            </div>
          )}
        </div>
        {running ? (
          <p className="fs-14 text-muted-foreground">{t("dialog.running")}</p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="pointer-coarse:h-11"
            onClick={onClose}
          >
            {t("dialog.cancel")}
          </Button>
          <Button
            type="button"
            className="aria-disabled:cursor-not-allowed pointer-coarse:h-11"
            aria-disabled={!ready || undefined}
            onClick={() => {
              if (!ready) return;
              void makePack(contents, t, tc);
              onClose();
            }}
          >
            <Download aria-hidden="true" />
            {t("dialog.download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
