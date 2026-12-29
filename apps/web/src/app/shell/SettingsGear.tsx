import { Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { WAITING_COUNT_API } from "@/lib/pictures/waitingCount";
import { useListCount } from "@/lib/useListCount";
import { hasPermission, useSessionStore } from "@/stores/session";
import { CountBadge } from "./CountBadge";
import { RailTip } from "./RailTip";

/**
 * Settings, as a gear beside the account button. It is a link to the page and
 * a sibling of the account menu's button, never inside it. It carries the
 * number of profile pictures that wait for the person's review, because
 * Settings is the only way into that list and nothing else tells a reviewer
 * that one is waiting. A role that may not review asks for nothing. It is
 * named by its tooltip and its label, since it has no text.
 */
export function SettingsGear({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const session = useSessionStore((state) => state.session);
  const waiting =
    useListCount(WAITING_COUNT_API, hasPermission(session, "users.manage"))
      .data ?? 0;
  const name =
    waiting > 0
      ? t("nav.settingsWaiting", { count: waiting })
      : t("nav.settings");
  return (
    <RailTip show side="top" tip={<span className="block">{name}</span>}>
      <NavLink
        to="/settings"
        onClick={onNavigate}
        aria-label={name}
        className="dx-entry dx-gear"
      >
        <Settings
          className="size-6 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        {waiting > 0 ? (
          <CountBadge
            aria-hidden="true"
            size="sm"
            className="absolute -top-0.5 -right-0.5"
          >
            {waiting > 99 ? "99+" : waiting.toLocaleString("en")}
          </CountBadge>
        ) : null}
      </NavLink>
    </RailTip>
  );
}
