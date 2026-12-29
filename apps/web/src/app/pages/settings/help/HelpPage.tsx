import {
  isHelpForRole,
  type HelpTopic,
  type Role,
  type SparkPlace,
} from "@orderpilot/shared";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useId, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useOpenOffers } from "@/features/directions/spark/useOpenOffers";
import { settingsAddress } from "../settingsAddress";
import { rolesInWords } from "./helpRoles";
import { HelpText } from "./HelpText";

/**
 * One page of the help guide: what to do, step by step, and a button to where
 * it is done. The button is the one Spark puts under its answer, and only for a
 * person whose job it is: anybody else reads whose it is.
 */
export function HelpPage({
  topic,
  role,
  title,
}: {
  topic: HelpTopic;
  role: Role;
  title: RefObject<HTMLHeadingElement | null>;
}) {
  const { t, i18n } = useTranslation([
    "settings",
    "common",
    "directions-spark",
  ]);
  const heading = useId();
  const mine = isHelpForRole(topic, role);
  const places: readonly SparkPlace[] =
    topic.page === null || !mine
      ? []
      : [{ place: topic.page, section: topic.section }];
  const offers = useOpenOffers()(places);
  return (
    <section
      aria-labelledby={heading}
      className="dx-card fs-16 flex min-w-0 flex-col items-start gap-4 p-(--dx-card-pad)"
    >
      <Button
        asChild
        variant="ghost"
        size="sm"
        // Up and out by its own room, so its words stand where a card's title does.
        className="-mt-2 -ml-3 pointer-coarse:-mt-3.5 pointer-coarse:h-11"
      >
        <Link to={settingsAddress("help")}>
          <ArrowLeft aria-hidden="true" />
          {t("help.all")}
        </Link>
      </Button>
      <h2
        id={heading}
        ref={title}
        tabIndex={-1}
        className="fs-20 max-w-prose scroll-mt-16 font-semibold text-balance"
      >
        {topic.title}
      </h2>
      {topic.roles === "everyone" || mine ? null : (
        <p className="fs-14 text-muted-foreground">
          {t("help.who", {
            roles: rolesInWords(t, topic.roles, i18n.language),
          })}
        </p>
      )}
      {topic.intro === undefined ? null : (
        <p className="max-w-prose">
          <HelpText>{topic.intro}</HelpText>
        </p>
      )}
      {topic.steps.length === 0 ? null : (
        <ol className="flex max-w-prose list-decimal flex-col gap-3 pl-6 marker:font-medium marker:text-muted-foreground">
          {topic.steps.map((step) => (
            <li key={step} className="pl-1">
              <HelpText>{step}</HelpText>
            </li>
          ))}
        </ol>
      )}
      {topic.note === undefined ? null : (
        <p className="fs-14 max-w-prose text-muted-foreground">
          <HelpText>{topic.note}</HelpText>
        </p>
      )}
      {offers.map(({ what, to }) =>
        to === null ? null : (
          <Button key={to} asChild className="mt-2">
            <Link to={to}>
              {t("directions-spark:opens.button", { what })}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ),
      )}
    </section>
  );
}
