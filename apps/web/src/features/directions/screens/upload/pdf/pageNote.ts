import type { TFunction } from "i18next";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import type { PageNote } from "./paper";

type Page = DocumentsPages200DataPagesItem;

/**
 * What a stored document's page holds, in words. That a model placed the boxes,
 * so that each is approximate (ADR 0085), and that a page has no text at all,
 * a person has to see. How many pieces of text the server's checks found only
 * describes the page to somebody who cannot see it.
 */
export function pageNote(
  page: Page | undefined,
  picture: boolean,
  t: TFunction<"directions-intake">,
): PageNote {
  const count = page?.segments.length ?? 0;
  if (picture) {
    return { text: t("picture.boxesNote", { count }), shown: true };
  }
  if (count === 0) return { text: t("pageView.noText"), shown: true };
  if (page?.readBy === "MODEL") {
    return { text: t("pageView.readByModel", { count }), shown: true };
  }
  const hidden =
    page?.segments.filter((segment) =>
      segment.flags.some((flag) => flag.flag === "hidden"),
    ).length ?? 0;
  const text = [
    t("pageView.found", { count }),
    hidden > 0 ? t("pageView.foundHidden", { count: hidden }) : null,
  ];
  return { text: text.filter(Boolean).join(" "), shown: false };
}
