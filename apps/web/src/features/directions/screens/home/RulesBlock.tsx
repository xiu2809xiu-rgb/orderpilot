import { useTranslation } from "react-i18next";
import { BlockPart } from "./BlockPart";
import { LineBones } from "./HomeBones";
import { HomeLine } from "./HomeLine";
import type { useBlockQueries } from "./useBlockQueries";

/** The rules there are today, for their shape while they load. */
const RULES = 6;

/**
 * The list of a role that manages settings: the business rules, what Spectra
 * settled at the 5 Nov briefing beside the drafts that still wait for its
 * answer, each with the value we hold. Each stays a setting, so no line leads
 * to a screen.
 */
export function RulesBlock({
  query,
}: {
  query: ReturnType<typeof useBlockQueries>["rules"];
}) {
  const { t } = useTranslation("directions-home");
  const { t: tHome } = useTranslation("home");
  return (
    <BlockPart
      title={tHome("rules.title")}
      query={query}
      items={query.data?.data ?? []}
      waiting={<LineBones rows={RULES} detail />}
      line={(rule) => (
        <HomeLine
          key={rule.id}
          title={tHome(`rules.names.${rule.id}`)}
          when={tHome(`rules.status.${rule.status}`)}
          detail={rule.value}
        />
      )}
      empty={{
        title: t("block.rules.emptyTitle"),
        description: t("block.rules.emptyDescription"),
      }}
    />
  );
}
