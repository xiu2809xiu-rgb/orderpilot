import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SparkLink } from "./SparkLink";
import type { OpenOffer } from "./useOpenOffers";

/**
 * The places an answer offers, each a link drawn as a button. Spark never
 * moves the person: the page changes only when they press one.
 */
export function SparkOpens({ offers }: { offers: readonly OpenOffer[] }) {
  const { t } = useTranslation("directions-spark");
  return (
    <ul aria-label={t("opens.label")} className="flex flex-col gap-2">
      {offers.map(({ what, to }) => (
        <li key={to ?? what} className="min-w-0">
          {to === null ? (
            <p className="fs-12 text-muted-foreground [overflow-wrap:anywhere]">
              {t("opens.unavailable", { what })}
            </p>
          ) : (
            // A file name can be long and have no spaces, so the words wrap.
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal [overflow-wrap:anywhere] pointer-coarse:min-h-11"
            >
              <SparkLink to={to}>
                <span className="min-w-0">{t("opens.button", { what })}</span>
                <ArrowRight aria-hidden="true" />
              </SparkLink>
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
