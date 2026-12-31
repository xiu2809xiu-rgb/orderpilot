import type { Session } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { toast } from "@/components/common/toast";
import { onTakenOver } from "@/lib/api/adopt-session";
import { landAs } from "./roleSwitch";

/**
 * All tabs of a browser share one sign-in. When somebody else has signed in at
 * another tab, this one becomes theirs too: it goes where a change of role here
 * would take them, and says why. The page is drawn anew at once, also when it
 * is about to be left: a dialog or a form that is open in it belongs to the
 * person before, and nothing in it may be pressed any more.
 */
export function useTakenOver(drawAnew: () => void): void {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const client = useQueryClient();
  const takeOver = useEffectEvent((session: Session) => {
    drawAnew();
    void landAs(session, { client, pathname, navigate });
    toast.failed(
      t("shell.takenOver.title", {
        name: session.user.displayName,
        role: t(`roles.${session.user.role}`),
      }),
      { description: t("shell.takenOver.text") },
    );
  });
  useEffect(
    () =>
      onTakenOver((session) => {
        takeOver(session);
      }),
    [],
  );
}
