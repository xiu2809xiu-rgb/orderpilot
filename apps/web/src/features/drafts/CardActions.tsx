import { Pencil, Send, Trash2 } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** Edit, Send and Discard, each only for a person who may. */
export function CardActions({
  describedBy,
  onEdit,
  onSend,
  onDiscard,
  editRef,
  sendRef,
  discardRef,
}: {
  describedBy: string;
  onEdit: (() => void) | null;
  onSend: (() => void) | null;
  onDiscard: (() => void) | null;
  editRef: Ref<HTMLButtonElement>;
  sendRef: Ref<HTMLButtonElement>;
  discardRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation("drafts");
  if (!onEdit && !onSend && !onDiscard) return null;
  const shared = {
    type: "button" as const,
    className: "max-sm:min-h-11",
    "aria-describedby": describedBy,
  };
  return (
    <div className="flex flex-wrap gap-2 max-sm:flex-col">
      {onEdit ? (
        <Button {...shared} ref={editRef} variant="outline" onClick={onEdit}>
          <Pencil aria-hidden="true" />
          {t("actions.edit")}
        </Button>
      ) : null}
      {onSend ? (
        <Button {...shared} ref={sendRef} variant="outline" onClick={onSend}>
          <Send aria-hidden="true" />
          {t("actions.send")}
        </Button>
      ) : null}
      {onDiscard ? (
        <Button
          {...shared}
          ref={discardRef}
          variant="ghost"
          onClick={onDiscard}
        >
          <Trash2 aria-hidden="true" />
          {t("actions.discard")}
        </Button>
      ) : null}
    </div>
  );
}
