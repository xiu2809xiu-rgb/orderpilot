import {
  HELP_IS_CLOSE,
  isHelpForRole,
  searchHelp,
  type HelpGroup,
  type HelpTopic,
  type Role,
} from "@orderpilot/shared";
import { Search } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { Input } from "@/components/ui/input";
import { whenIdle } from "@/lib/deferred";
import { useSettledText } from "@/lib/useSettledText";
import { HelpGroups } from "./HelpGroups";
import { rolesInWords } from "./helpRoles";
import { HelpTopicLinks } from "./HelpTopicLinks";

/** The most pages a search lists. Past these, another word finds more than another row. */
const MOST = 8;
/** How long after the last key the outcome is said. */
const SETTLE_MS = 500;

const pagesFor = (typed: string): readonly HelpTopic[] =>
  searchHelp(typed, true)
    .filter(({ score }) => score >= HELP_IS_CLOSE)
    .slice(0, MOST)
    .map(({ topic }) => topic);

/**
 * The way into the help guide: one search, and under it every page by subject.
 * What is typed is found at once, on this computer. That nothing fits is said
 * only when the person has stopped typing, and the subjects stay to look through.
 */
export function HelpGuide({
  role,
  typed,
  onType,
  opened,
}: {
  role: Role;
  typed: string;
  onType: (typed: string) => void;
  opened: HelpGroup | undefined;
}) {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const settled = useSettledText(typed, SETTLE_MS);
  const found = pagesFor(typed);
  const count = pagesFor(settled).length;
  const nothing = settled.trim() !== "" && count === 0;
  // The first search prepares the whole guide, which would be felt at the first key.
  useEffect(() => whenIdle(() => void searchHelp("")), []);

  return (
    <Section title={t("help.title")} work>
      <form
        role="search"
        className="relative mb-4"
        onSubmit={(event) => {
          event.preventDefault();
          // On to what was found. On a phone this also puts the keyboard away.
          list.current?.querySelector("a")?.focus();
        }}
      >
        <label htmlFor={id} className="sr-only">
          {t("help.search")}
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={id}
          type="search"
          value={typed}
          placeholder={t("help.search")}
          enterKeyHint="search"
          // The slash key finds this field (see app/shell/shortcuts.ts).
          data-quick-search=""
          aria-keyshortcuts="/"
          className="h-11 pl-10.5 text-ellipsis md:text-base"
          onChange={(event) => {
            onType(event.target.value);
          }}
        />
      </form>
      <p
        role="status"
        className={
          nothing && found.length === 0
            ? "fs-14 pb-4 text-muted-foreground"
            : "sr-only"
        }
      >
        {settled.trim() === ""
          ? null
          : t(nothing ? "help.none" : "help.found", { count })}
      </p>
      {found.length > 0 ? (
        <div ref={list}>
          <HelpTopicLinks
            topics={found}
            beside={(topic) =>
              topic.roles === "everyone" ||
              isHelpForRole(topic, role) ? null : (
                <span className="fs-12 shrink-0 text-muted-foreground">
                  {topic.roles.length > 2
                    ? t("help.others")
                    : rolesInWords(t, topic.roles, i18n.language)}
                </span>
              )
            }
          />
        </div>
      ) : (
        <HelpGroups role={role} opened={opened} />
      )}
    </Section>
  );
}
