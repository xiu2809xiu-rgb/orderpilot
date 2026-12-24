import { Paperclip } from "lucide-react";
import { Suspense, lazy, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { hasPermission, useSessionStore } from "@/stores/session";

// The dialog and the upload pieces it reuses load when it is first opened, so
// they stay out of the page's first chunk.
const AttachFileDialog = lazy(() =>
  import("./AttachFileDialog").then((module) => ({
    default: module.AttachFileDialog,
  })),
);

/**
 * The Attach button under the footer's list (#656). It is drawn only for a
 * role that holds both `orders.edit` and `documents.upload`, and only on a
 * saved draft (the state is checked where the form's parts are built, in
 * `useOrderParts`, which passes this component only to a draft that is not
 * read-only); the server refuses everyone else with a 403 as well, so hiding
 * it is never the control. A plain button: the form's primary action is Save.
 */
export function AttachFooter({ orderNo }: { orderNo: string }) {
  const { t } = useTranslation("orders");
  const session = useSessionStore((state) => state.session);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (
    !hasPermission(session, "orders.edit") ||
    !hasPermission(session, "documents.upload")
  )
    return null;
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        size="sm"
        className="pointer-coarse:h-11"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Paperclip aria-hidden="true" />
        {t("attachments.button")}
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <AttachFileDialog
            orderNo={orderNo}
            onClose={() => {
              setOpen(false);
              // Radix returns focus to the trigger on close; keep it explicit for a lazy mount.
              trigger.current?.focus();
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}
