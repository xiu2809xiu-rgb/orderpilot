import { useTranslation } from "react-i18next";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";

/**
 * While a vision model reads the pictures of a document: what is being done,
 * and which page it is on, from the count the server keeps. Said in words, so
 * that nothing rests on a spinner (ADR 0085).
 */
export function VisionProgress({
  vision,
}: {
  vision: NonNullable<DocumentsRead200Data["vision"]>;
}) {
  const { t } = useTranslation("directions-intake");
  const page = Math.min(vision.pagesRead + 1, vision.pagesTotal);
  return (
    <p className="fs-14 text-muted-foreground">
      {t("readText.vision.reading")}.{" "}
      {t("readText.vision.progress", { page, total: vision.pagesTotal })}
    </p>
  );
}
