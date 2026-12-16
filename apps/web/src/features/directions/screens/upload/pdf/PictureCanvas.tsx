import { useEffect, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import "../upload.css";
import "./pdf.css";

/**
 * A stored photo or scan, drawn as a picture under the boxes laid over it. The
 * frame takes the page's own shape from the server before the bytes arrive, so
 * nothing moves when the picture does. The picture has a text alternative that
 * says where the words are: the list "Text the AI read" is the way to them for
 * anyone who cannot see it. The object URL lives as long as the picture is on
 * screen, and goes with it (ADR 0085).
 */
export function PictureCanvas({
  name,
  page,
  bytes,
  mediaType,
  layer,
}: {
  name: string;
  page: DocumentsPages200DataPagesItem;
  bytes: ArrayBuffer;
  mediaType: string;
  /** Laid over the picture: the boxes of the fields, and of a line a person chose. */
  layer?: ReactNode;
}) {
  const { t } = useTranslation("directions-intake");
  const url = useMemo(
    () => URL.createObjectURL(new Blob([bytes], { type: mediaType })),
    [bytes, mediaType],
  );
  useEffect(
    () => () => {
      URL.revokeObjectURL(url);
    },
    [url],
  );
  return (
    <div className="flex flex-col gap-s1">
      <div
        data-slot="page-sheet"
        data-picture="true"
        className="dx-pdf-sheet relative w-full overflow-hidden ring-1 ring-border"
        style={{
          aspectRatio: `${String(page.widthPt)} / ${String(page.heightPt)}`,
          borderRadius: "var(--radius-control)",
        }}
      >
        <img
          src={url}
          alt={t("picture.alt", { page: page.pageNo, name })}
          draggable={false}
          className="absolute inset-0 size-full object-fill"
        />
        {layer}
      </div>
      <p className="fs-14 text-muted-foreground">
        {t("picture.boxesNote", { count: page.segments.length })}
      </p>
    </div>
  );
}
