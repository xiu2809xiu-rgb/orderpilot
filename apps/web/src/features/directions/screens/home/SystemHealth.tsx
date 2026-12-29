import { CircleCheck, CircleX, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useSystemCheckStatuses } from "@/lib/api/generated/endpoints/system/system";
import { LeadBones } from "./HomeBones";
import { HomeLead } from "./HomeLead";
import { HomePart } from "./HomePart";
import { HomeQuery } from "./HomeQuery";

/**
 * The first question of a role that manages settings: is everything up? Each
 * readiness check runs when the page opens, and again on request. The reason a
 * check failed stays in the server's log, so this shows up or down only.
 */
export function SystemHealth() {
  const { t } = useTranslation("home");
  const query = useSystemCheckStatuses();
  const checks = query.data?.data ?? [];
  const down = checks.filter((check) => check.status === "down").length;

  return (
    <HomePart title={t("health.title")}>
      <HomeQuery query={query} loading={<LeadBones manyFacts />}>
        <HomeLead
          sentence={
            down === 0
              ? t("health.allUp")
              : t("health.someDown", { count: down })
          }
          facts={checks.map((check) => {
            const up = check.status === "up";
            const Icon = up ? CircleCheck : CircleX;
            const name = t(`health.names.${check.name}`, {
              defaultValue: check.name,
            });
            return (
              <span
                key={check.name}
                className="inline-flex items-center gap-1.5"
              >
                <Icon
                  aria-hidden="true"
                  className={
                    up ? "size-4 text-success" : "size-4 text-destructive"
                  }
                />
                {t(up ? "health.up" : "health.down", { name })}
              </span>
            );
          })}
          action={
            <Button
              variant="outline"
              size="lg"
              className="w-full sm:w-auto"
              disabled={query.isFetching}
              onClick={() => {
                void query.refetch();
              }}
            >
              <RotateCw
                aria-hidden="true"
                className={query.isFetching ? "motion-safe:animate-spin" : ""}
              />
              {t("health.again")}
            </Button>
          }
        />
      </HomeQuery>
    </HomePart>
  );
}
