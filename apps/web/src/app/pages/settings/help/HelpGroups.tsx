import {
  HELP_GROUPS,
  HELP_TOPICS,
  isHelpForRole,
  type HelpGroup,
  type Role,
} from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Fold } from "@/components/parts/Fold";
import { HelpTopicLinks } from "./HelpTopicLinks";

/**
 * Every page of the guide, folded away by subject. Inside a group a person's
 * own work comes first, and what other roles do stands quieter under it.
 */
export function HelpGroups({
  role,
  opened,
}: {
  role: Role;
  /** The group of the page that was just read. */
  opened: HelpGroup | undefined;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-col gap-2">
      {HELP_GROUPS.map((group) => {
        const topics = HELP_TOPICS.filter((topic) => topic.group === group);
        const own = topics.filter((topic) => isHelpForRole(topic, role));
        const others = topics.filter((topic) => !isHelpForRole(topic, role));
        return (
          <Fold
            key={group}
            summary={t(`help.groups.${group}`)}
            open={group === opened}
          >
            <div className="pt-1 pb-3 pl-4">
              <HelpTopicLinks topics={own} />
              {others.length > 0 ? (
                <>
                  <p className="fs-12 pt-3 pb-1 font-medium text-muted-foreground">
                    {t("help.otherRoles")}
                  </p>
                  <HelpTopicLinks topics={others} quiet />
                </>
              ) : null}
            </div>
          </Fold>
        );
      })}
    </div>
  );
}
