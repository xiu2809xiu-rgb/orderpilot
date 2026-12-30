import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { DoneItem } from "./doneToday";
import { useOrderLinks } from "./homeLinks";

const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Singapore",
});

/** Lines drawn before a person asks for the rest. */
const SHOWN = 3;

/**
 * What the person finished today, from this screen or from an order's page,
 * newest first: small, because it is behind them. Each line says what was done
 * and when, and is the link to that order. The tasks API lists only open
 * tasks, so this list is the browser's own (`doneToday.ts`) and an Undo takes
 * a line out again.
 */
export function DoneList({ done }: { done: readonly DoneItem[] }) {
  const { t } = useTranslation("directions-home");
  const { t: tHome } = useTranslation("home");
  const links = useOrderLinks();
  const [all, setAll] = useState(false);
  if (done.length === 0) {
    return <p className="home-entry home-done">{t("timeline.done.empty")}</p>;
  }
  const shown = all ? done : done.slice(0, SHOWN);
  return (
    <ul>
      {shown.map(({ kind, orderNo, at }) => (
        <li
          key={`${kind}-${orderNo}-${String(at.getTime())}`}
          className="home-entry home-done"
        >
          <Link to={links.order(orderNo)} className="home-line-link">
            {/* Every kind has its words, including two that nothing records
                now (a payment, a review): an earlier build may have left such
                a line in this browser, and a missing key would print as the key. */}
            {t("timeline.done.at", {
              what: tHome(`needs.done.${kind}`, { orderNo }),
              time: TIME.format(at),
            })}
          </Link>
        </li>
      ))}
      {done.length > SHOWN ? (
        <li className="home-entry home-more">
          <button
            type="button"
            aria-expanded={all}
            className="home-fact-link"
            onClick={() => {
              setAll((on) => !on);
            }}
          >
            {all
              ? t("timeline.done.fewer")
              : t("timeline.done.all", { count: done.length })}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
