import { useTranslation } from "react-i18next";
import { useSessionStore } from "@/stores/session";
import "./home.css";
import { HomeActions } from "./HomeActions";
import { HomeHeader } from "./HomeHeader";
import { HomeTimeline } from "./HomeTimeline";
import { RoleBlock } from "./RoleBlock";
import { StepRow } from "./StepRow";
import { SystemHealth } from "./SystemHealth";
import { useHomeAccess } from "./homeAccess";
import { useBlockQueries } from "./useBlockQueries";
import { useHomeActions } from "./useHomeActions";

/** The part of the day in Singapore, for the greeting. */
function partOfDay(at: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Asia/Singapore",
    }).format(at),
  );
  if (hour < 12) return "morning";
  return hour < 18 ? "afternoon" : "evening";
}

/**
 * Home, for the signed-in role: one column on the plain ground, the most
 * important thing first and large, and every part after it quieter (ADR 0114).
 * A role with an inbox has its timeline, then the buttons that start an order,
 * then the orders in each step where it may read the tracker; one that decides
 * approvals has the overdue orders before the steps. A role without an inbox
 * has the one list that is its own where the timeline would be, its first entry
 * large; a role that manages settings has the health of its services there
 * instead, then the business rules. Which list is whose is decided by
 * permission (`homeAccess.ts`), and a part that has nothing for the role is not
 * drawn. What stands under a list is seen once the list is there, because only
 * then its place is known (`.dx-late`, styles/motion.css). HomeScreen starts
 * this component again for the next person.
 */
export function HomeBody() {
  const { t } = useTranslation("directions-home");
  const name = useSessionStore((state) => state.session?.user.displayName);
  const access = useHomeAccess();
  const actions = useHomeActions();
  const queries = useBlockQueries(access.block, access.extra);
  const first = (name ?? "").split(" ")[0] ?? "";

  return (
    <div className="dx-sheet dx-page home-page">
      <HomeHeader
        title={t(`greeting.${partOfDay(new Date())}`, { name: first })}
      />
      {access.block === "tasks" ? (
        <HomeTimeline enabled={access.tasks} filled={!actions.filled} />
      ) : (
        <>
          {access.health ? <SystemHealth /> : null}
          <RoleBlock
            block={access.block}
            queries={queries}
            lead={!access.health}
          />
        </>
      )}
      <HomeActions {...actions} />
      {access.extra ? (
        <div className="dx-late">
          <RoleBlock block={access.extra} queries={queries} lead={false} />
        </div>
      ) : null}
      <StepRow />
    </div>
  );
}
