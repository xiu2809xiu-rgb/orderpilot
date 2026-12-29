import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { startsFreshNightly } from "@/lib/demo-reset";
import { useAuthOptions } from "./useAuthOptions";

/**
 * Says the AI and Business Central are stand-ins, but only where demo mode is
 * on, and that the demo starts fresh every night, but only where it does. This
 * is the place for it: a person reads it before they enter anything. While that
 * is not known, its line is held, so the card does not grow by a line when the
 * roles arrive.
 */
export function SignInDemoNote() {
  const { t } = useTranslation("signin");
  const options = useAuthOptions();
  if (options.isPending) {
    return <Skeleton aria-hidden="true" className="h-4 w-4/5" />;
  }
  return options.data?.demoMode === true ? (
    <p className="fs-12 text-muted-foreground">
      {t("login.demoNote")}
      {startsFreshNightly(options.data.demoResetAt)
        ? ` ${t("login.demoFresh")}`
        : null}
    </p>
  ) : null;
}
