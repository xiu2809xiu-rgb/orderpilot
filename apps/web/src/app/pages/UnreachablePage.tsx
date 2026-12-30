import { CloudOff } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { openAgain } from "@/lib/api/auth";
import { describeError } from "@/lib/errors";
import { useSessionStore } from "@/stores/session";
import { BarePage } from "./BarePage";
import { StatusPage } from "./StatusPage";

/**
 * The server does not say who is signed in, so nothing can open yet. It is not
 * the sign-in page: nobody was signed out, and a password would not help.
 *
 * Every word and part of it is in the first bundle. What loads later would not
 * arrive either, so the trace id has no copy button here: that one's words are
 * in a file of their own.
 */
export function UnreachablePage() {
  const { t } = useTranslation();
  const problem = useSessionStore((state) => state.problem);
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState(false);
  const { message, traceId } = describeError(problem, t);

  async function tryAgain() {
    setTrying(true);
    await openAgain();
    // Still drawn, so it did not work: the app would have taken its place.
    setTrying(false);
    setTried(true);
  }

  return (
    <BarePage>
      <StatusPage
        icon={CloudOff}
        title={t("errors.unreachable.title")}
        intro={t("errors.unreachable.description")}
        actions={
          <Button
            // Not `disabled`, which would drop the keyboard's place on the button.
            aria-disabled={trying || undefined}
            aria-busy={trying || undefined}
            className="aria-disabled:cursor-wait"
            onClick={() => {
              if (!trying) void tryAgain();
            }}
          >
            {trying ? t("errors.unreachable.trying") : t("errors.retry")}
          </Button>
        }
        sectionTitle={t("errors.unreachable.sectionTitle")}
      >
        <p className="fs-14">{message}</p>
        {traceId ? (
          <p className="fs-14 flex flex-wrap items-center gap-x-2 text-muted-foreground">
            {t("errors.traceId")}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono break-all text-foreground">
              {traceId}
            </code>
          </p>
        ) : null}
        <p role="status" className="fs-14 text-muted-foreground">
          {tried && !trying ? t("errors.unreachable.still") : null}
        </p>
      </StatusPage>
    </BarePage>
  );
}
