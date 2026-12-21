import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import { Badge } from "@/components/kit/Badge";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";

type ModelRead = NonNullable<DocumentsFields200Data["modelRead"]>;

/**
 * Above the fields of a document that a vision model read from a picture: who
 * read it and how, that it can misread digits, that every value is to be
 * checked against its box, and that nothing is confirmed. "Requires approval"
 * is on the banner as it is on every field, so a person who reads only this
 * far still knows an AI read the page and a person decides. The word "exact"
 * is never said of a scan (ADR 0085).
 */
export function ModelReadBanner({ modelRead }: { modelRead: ModelRead }) {
  const { t } = useTranslation("directions-intake");
  return (
    <Alert variant="warning" data-slot="model-read-banner">
      <AlertTitle>{t("modelRead.title")}</AlertTitle>
      <AlertDescription>{t("modelRead.warning")}</AlertDescription>
      <AlertDescription>
        <span className="flex flex-wrap items-center gap-s2">
          <Badge variant="warning" size="lg">
            <Sparkles aria-hidden="true" />
            {t("found.row.requires")}
          </Badge>
          <span className="numeral">
            {t("modelRead.who", {
              model: modelRead.model,
              promptVersion: modelRead.promptVersion,
            })}
          </span>
        </span>
      </AlertDescription>
      {modelRead.linesLeftOut > 0 ? (
        <AlertDescription>
          {t("modelRead.leftOut", { count: modelRead.linesLeftOut })}
        </AlertDescription>
      ) : null}
    </Alert>
  );
}
