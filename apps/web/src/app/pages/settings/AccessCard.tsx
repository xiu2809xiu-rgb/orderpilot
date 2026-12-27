import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Fold } from "@/components/parts/Fold";
import { Section } from "@/components/parts/Section";
import { SettingFootnote } from "@/components/parts/SettingRow";
import { Button } from "@/components/ui/button";
import { hasPermission, useSessionStore } from "@/stores/session";
import { describeAccess } from "./accessGroups";

/**
 * What the role is for, in one sentence, and behind a fold what it lets the
 * person do, in a line for each kind of work. The list is read from the
 * permissions the session holds, so it follows the matrix when area 4 changes
 * it. The permission codes are never shown: they mean nothing to the person
 * who holds them.
 */
export function AccessCard() {
  const { t } = useTranslation(["settings", "common", "governance"]);
  const session = useSessionStore((state) => state.session);
  if (!session) return null;
  const groups = describeAccess(session.permissions, t);
  // A role that is removed later has no sentence of its own.
  const purpose = t(`account.roleBlurb.${session.user.role}`, {
    defaultValue: "",
  });
  return (
    <Section title={t("account.access.title")}>
      {purpose ? <p className="fs-14 max-w-prose">{purpose}</p> : null}
      {groups.length === 0 ? (
        <p className="fs-14 text-muted-foreground">
          {t("account.access.none")}
        </p>
      ) : (
        <Fold summary={t("account.access.all")} className="mt-s1">
          {/* The names keep one width, so that the sentences beside them
              share a left edge. */}
          <dl className="fs-14 mt-s2 flex flex-col gap-s2">
            {groups.map((group) => (
              <div
                key={group.id}
                className="grid gap-x-s3 sm:grid-cols-[11rem_minmax(0,1fr)]"
              >
                <dt className="font-medium">{group.title}</dt>
                <dd className="max-w-prose text-muted-foreground">
                  {group.sentence}
                </dd>
              </div>
            ))}
          </dl>
        </Fold>
      )}
      {hasPermission(session, "roles.read") ? (
        <Button asChild variant="link" className="mt-s2 -ml-s2 h-auto">
          <Link to="/governance?tab=matrix">
            {t("account.access.everyRole")}
          </Link>
        </Button>
      ) : null}
      {session.user.role === "SYSTEM_ADMIN" ? null : (
        <SettingFootnote>{t("account.access.footnote")}</SettingFootnote>
      )}
    </Section>
  );
}
