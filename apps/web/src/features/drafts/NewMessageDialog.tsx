import type { DraftKind, DraftMode } from "@orderpilot/shared";
import { PenLine, Sparkles } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRestoreFocus } from "@/lib/useRestoreFocus";
import { KindChoice } from "./KindChoice";

/**
 * What the message is about, then who writes the first version. A person who
 * came to ask for a revised PO has answered the first, so only the second is
 * left.
 */
export function NewMessageDialog({
  about,
  onChoose,
  onClose,
}: {
  about: "CUSTOMER_REVISE_PO" | null;
  onChoose: (kind: DraftKind, mode: DraftMode) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("drafts");
  const aboutId = useId();
  const [picked, setPicked] = useState<DraftKind>("CUSTOMER_ORDER_UPDATE");
  const chosen = useRef<HTMLButtonElement>(null);
  const write = useRef<HTMLButtonElement>(null);
  const focus = useRestoreFocus(() => chosen.current ?? write.current);
  const kind = about ?? picked;
  const words = about ? "request" : "dialog";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md" {...focus}>
        <DialogHeader className="text-left">
          <DialogTitle>{t(`${words}.title`)}</DialogTitle>
          <DialogDescription id={aboutId}>
            {t(`${words}.about`)}
          </DialogDescription>
        </DialogHeader>
        {about ? null : (
          <KindChoice
            labelledBy={aboutId}
            kind={picked}
            onKind={setPicked}
            chosenRef={chosen}
          />
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="max-sm:min-h-11"
            onClick={() => {
              onChoose(kind, "blank");
            }}
          >
            <PenLine aria-hidden="true" />
            {t("dialog.blank")}
          </Button>
          <Button
            ref={write}
            type="button"
            className="max-sm:min-h-11"
            onClick={() => {
              onChoose(kind, "ai");
            }}
          >
            <Sparkles aria-hidden="true" />
            {t("dialog.ai")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
