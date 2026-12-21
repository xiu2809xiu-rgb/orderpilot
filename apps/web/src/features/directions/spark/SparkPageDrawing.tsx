import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import { PageFailure } from "../screens/upload/pdf/PageFailure";
import { dataUrlOf } from "../screens/upload/pdf/PictureCanvas";
import { fileMediaTypeOf } from "../screens/upload/pdf/useDocumentFile";
import { useDrawnPage } from "../screens/upload/pdf/useDrawnPage";
import type { usePdfDocument } from "../screens/upload/pdf/usePdfDocument";
import { useStableWidth } from "../screens/upload/pdf/useStableWidth";

/** A page of this width is enough to see which page Spark read, and light to draw. */
export const WIDTH_PX = 220;

type Shape = DocumentsPages200DataPagesItem;

export function SparkPageDrawing({
  name,
  page,
  shape,
  bytes,
  picture,
  pdf,
  onSettled,
}: {
  name: string;
  page: number;
  shape: Shape;
  bytes: ArrayBuffer;
  picture: boolean;
  pdf: ReturnType<typeof usePdfDocument>;
  onSettled: (outcome: "ok" | "failed" | null) => void;
}) {
  const { t } = useTranslation("directions-spark");
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useStableWidth(box);
  const ready = pdf.state.status === "ready" ? pdf.state : undefined;
  const drawing = useDrawnPage(canvas, {
    pdf: ready?.pdf,
    lib: ready?.lib,
    pageNo: page,
    size: shape,
    width,
  });
  const url = useMemo(
    () => (picture ? dataUrlOf(bytes, fileMediaTypeOf(name)) : null),
    [picture, bytes, name],
  );
  const alt = t("page.alt", { page, name });
  const failure =
    pdf.state.status === "failed"
      ? pdf.state.error
      : drawing.failed
        ? drawing.error
        : null;
  const outcome =
    failure !== null ? "failed" : picture || drawing.drawn ? "ok" : null;
  useEffect(() => {
    onSettled(outcome);
  }, [outcome, onSettled]);
  if (failure !== null)
    return <PageFailure error={failure} onRetry={pdf.retry} />;
  return (
    <div
      ref={box}
      style={{
        width: WIDTH_PX,
        aspectRatio: `${String(shape.widthPt)} / ${String(shape.heightPt)}`,
      }}
      className="relative overflow-hidden rounded-md bg-white ring-1 ring-border"
    >
      {url === null ? (
        <canvas
          ref={canvas}
          // A canvas holds nothing assistive technology can read: role img with a label names it.
          // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role
          role="img"
          aria-label={alt}
          className="absolute inset-0 size-full"
        />
      ) : (
        <img
          src={url}
          alt={alt}
          draggable={false}
          className="absolute inset-0 size-full object-fill"
        />
      )}
    </div>
  );
}
