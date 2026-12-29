import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { WordBlock } from "@/components/common/WordBlock";
import { Skeleton } from "@/components/ui/skeleton";
import { useTrackerFlow } from "@/lib/api/generated/endpoints/tracker/tracker";
import { HomeQuery } from "./HomeQuery";
import { useHomeAccess } from "./homeAccess";
import { useOrderLinks } from "./homeLinks";

const STEPS = 9;

/** The row itself while its figures are on their way, with a block for each figure and name. */
function StepBones() {
  return (
    <div className="home-steps" aria-hidden="true">
      {Array.from({ length: STEPS }, (_, index) => (
        <div key={index} className="home-step">
          <div className="home-step-link">
            <Skeleton className="my-1 h-5 w-8" />
            <Skeleton className="my-0.5 h-4 w-20 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The orders at each of the nine steps of the sales flow, as one slim row from
 * left to right. The step that holds the most is in the accent colour, because
 * that is where orders wait, and each step opens the orders at it. A role that
 * may not read the tracker has no such row. The tracker follows only the sample
 * orders for now, and the words beside the heading say so.
 */
export function StepRow() {
  const { t } = useTranslation("directions-home");
  const id = useId();
  const { tracker } = useHomeAccess();
  const links = useOrderLinks();
  const flow = useTrackerFlow({ query: { enabled: tracker } });
  if (!tracker) return null;
  // When the tracker follows stored orders too, its `mock` is no longer always
  // true and this line stops compiling: the words must then tell them apart.
  flow.data?.meta.mock satisfies true | undefined;
  const steps = flow.data?.data.steps ?? [];
  const most = Math.max(...steps.map((step) => step.count));
  const busiest = steps.find((step) => step.count > 0 && step.count === most);

  return (
    <section aria-labelledby={id} className="dx-late">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="home-label">
          {t("flows.title")}
        </h2>
        {flow.data ? (
          <p className="fs-14 text-muted-foreground tabular-nums">
            {t("flows.samples", { count: flow.data.data.openOrders })}
          </p>
        ) : flow.isPending ? (
          <div className="fs-14">
            <WordBlock className="w-32" />
          </div>
        ) : null}
      </div>
      <HomeQuery query={flow} loading={<StepBones />}>
        <ol className="home-steps">
          {steps.map((step) => {
            const href = links.step(step.id);
            // The figure stands above the name and is read after it, once:
            // "PI sent 8 orders".
            const body = (
              <>
                <span aria-hidden="true" className="home-step-count">
                  {step.count}
                </span>
                <span className="home-step-name">
                  {t(`flows.short.${step.id}`)}
                </span>{" "}
                <span className="sr-only">
                  {t("flows.orders", { count: step.count })}
                  {step.id === busiest?.id ? `, ${t("flows.busiest")}` : null}
                </span>
              </>
            );
            return (
              <li
                key={step.id}
                className="home-step"
                data-busiest={step.id === busiest?.id ? "" : undefined}
              >
                {href ? (
                  <Link to={href} className="home-step-link">
                    {body}
                  </Link>
                ) : (
                  <span className="home-step-link">{body}</span>
                )}
              </li>
            );
          })}
        </ol>
      </HomeQuery>
    </section>
  );
}
