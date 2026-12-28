import type { TwoStepStatus } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { twoStepStatusKey } from "@/app/pages/settings/useTwoStepStatus";
import { ProgressButton } from "@/components/common/ProgressButton";
import { toast } from "@/components/common/toast";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { formatDay } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import { markResetNoticeSeen } from "./resetNoticeApi";

/**
 * Tells a person that their two-step verification was turned off, when, and
 * by which role (or an operator), never by whom (#390, #649). It stays until the person presses Got
 * it: showing it proves nothing, so it never marks itself seen. A mark that
 * fails says the server's reason and its trace ID, as the bell does, and the
 * notice stays.
 */
export function ResetNotice({
  status,
  onTurnOn,
}: {
  status: TwoStepStatus;
  /** Opens the card's setup dialog. */
  onTurnOn: () => void;
}) {
  const { t } = useTranslation("governance");
  const userId = useSessionStore((state) => state.session?.user.id);
  const client = useQueryClient();
  const titleId = useId();
  const confirmation = useRef<HTMLParagraphElement>(null);
  // The notice a press was sent for. A second press sends nothing, even in the
  // moment after the answer and before the card's status drops the notice.
  const sentFor = useRef<string | null>(null);
  const [justSeen, setJustSeen] = useState(false);
  const mark = useMutation({
    mutationFn: markResetNoticeSeen,
    onSuccess: (next) => {
      setJustSeen(true);
      client.setQueryData(twoStepStatusKey(userId), next);
    },
    onError: (error) => {
      sentFor.current = null;
      toast.failed(
        t("resetNotice.seenFailed"),
        error instanceof ApiError
          ? {
              description: t("notices.reason", {
                reason: error.message,
                traceId: error.traceId,
              }),
            }
          : {},
      );
    },
  });

  const notice = status.resetNotice;
  // The card's status can arrive a render after the mark's answer, so this
  // waits for the line itself, not for the answer.
  const confirming = justSeen && !notice;

  // The notice goes once it is seen, so focus moves to the line that replaced it.
  useEffect(() => {
    if (confirming) confirmation.current?.focus();
  }, [confirming]);

  if (!notice) {
    return confirming ? (
      <p
        ref={confirmation}
        tabIndex={-1}
        role="status"
        className="mb-s4 fs-14 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t("resetNotice.seen")}
      </p>
    ) : null;
  }

  const off = status.state === "off";
  const canTurnOn = off && status.hasPassword && !status.demoAdminBlocked;
  return (
    <Alert variant="warning" className="mb-s4" aria-labelledby={titleId}>
      <AlertTitle id={titleId}>
        {t("resetNotice.title", {
          who: notice.byRole
            ? t(`resetNotice.who.${notice.byRole}`)
            : t("resetNotice.byOperator"),
          date: formatDay(notice.at),
        })}
      </AlertTitle>
      {off ? (
        <AlertDescription>{t("resetNotice.body")}</AlertDescription>
      ) : null}
      <AlertAction>
        {canTurnOn ? (
          <Button variant="outline" onClick={onTurnOn}>
            {t("resetNotice.turnOn")}
          </Button>
        ) : null}
        <ProgressButton
          variant="ghost"
          progress={mark.isPending ? "working" : "idle"}
          aria-describedby={titleId}
          onClick={() => {
            if (sentFor.current === notice.id) return;
            sentFor.current = notice.id;
            mark.mutate(notice.id);
          }}
        >
          {t("resetNotice.gotIt")}
        </ProgressButton>
      </AlertAction>
    </Alert>
  );
}
