import {
  DRAFT_KINDS,
  type DraftKind,
  type DraftMode,
} from "@orderpilot/shared";
import { Circle, CircleDot, PenLine, Sparkles } from "lucide-react";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useRestoreFocus } from "@/lib/useRestoreFocus";

/** One question, what the message is about, then who writes the first version. */
export function NewMessageDialog({
  initial,
  onChoose,
  onClose,
}: {
  initial: DraftKind;
  onChoose: (kind: DraftKind, mode: DraftMode) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("drafts");
  const id = useId();
  const [kind, setKind] = useState<DraftKind>(initial);
  const chosen = useRef<HTMLButtonElement>(null);
  const focus = useRestoreFocus(() => chosen.current);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md" {...focus}>
        <DialogHeader className="text-left">
          <DialogTitle>{t("dialog.title")}</DialogTitle>
          <DialogDescription id={`${id}-about`}>
            {t("dialog.about")}
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          aria-labelledby={`${id}-about`}
          value={kind}
          onValueChange={(next) => {
            const found = DRAFT_KINDS.find((one) => one === next);
            if (found) setKind(found);
          }}
        >
          {DRAFT_KINDS.map((one) => (
            <RadioGroupItem
              key={one}
              ref={one === kind ? chosen : undefined}
              value={one}
              aria-labelledby={`${id}-${one}`}
              aria-describedby={`${id}-${one}-help`}
              className="flex w-full cursor-pointer items-start gap-3 rounded-md border p-s2 text-left data-[state=checked]:border-primary data-[state=checked]:bg-accent"
            >
              {one === kind ? (
                <CircleDot
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-primary"
                />
              ) : (
                <Circle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
              )}
              <span className="space-y-1">
                <span id={`${id}-${one}`} className="fs-14 block font-medium">
                  {t(`kind.${one}`)}
                </span>
                <span
                  id={`${id}-${one}-help`}
                  className="fs-14 block text-muted-foreground"
                >
                  {t(`help.${one}`)}
                </span>
              </span>
            </RadioGroupItem>
          ))}
        </RadioGroup>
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
