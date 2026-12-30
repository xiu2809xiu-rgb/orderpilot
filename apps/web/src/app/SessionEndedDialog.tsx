import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRestoreFocus } from "@/lib/useRestoreFocus";
import { useSessionStore } from "@/stores/session";
import { DemoStartedFresh } from "./DemoStartedFresh";
import { SignInForm } from "./SignInForm";

/**
 * When a session ends, this sits over the page instead of replacing it. The
 * page stays mounted, so a half-filled form is still there after the sign-in.
 * It goes by itself when somebody has signed in at another tab meanwhile. Only
 * a demo that started fresh has nothing to come back to.
 */
export function SessionEndedDialog() {
  const { t } = useTranslation("signin");
  const queryClient = useQueryClient();
  const open = useSessionStore((state) => state.status === "expired");
  const email = useSessionStore((state) => state.session?.user.email);
  const startedFresh = useSessionStore((state) => state.startedFresh);
  // The page stays as it was left, and so does the keyboard's place in it.
  const focus = useRestoreFocus();

  return (
    <Dialog open={open}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={focus.onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        {startedFresh ? (
          <DemoStartedFresh />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("sessionEnded.title")}</DialogTitle>
              <DialogDescription>
                {t("sessionEnded.description")}
              </DialogDescription>
            </DialogHeader>
            <SignInForm
              idPrefix="expired"
              defaultEmail={email}
              onSignedIn={() => {
                // Whatever failed with a 401 is fetched again.
                void queryClient.invalidateQueries();
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
