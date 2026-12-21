import type { DocumentsPages200DataPagesItemSegmentsItem } from "@/lib/api/generated/model";

const percent = (fraction: number) => `${String(fraction * 100)}%`;

/**
 * A faint outline over each piece of text the server found, placed in percent
 * of the page's own box, so it holds its place at any width. Decoration only:
 * it takes no pointer, has no listeners and is hidden from assistive technology
 * (the text alternative of the page says what it holds). The caller mounts it
 * after the page is drawn.
 */
export function OutlineLayer({
  segments,
  onlyHidden = false,
}: {
  segments: readonly DocumentsPages200DataPagesItemSegmentsItem[];
  /** True under the boxes of the fields: only text that may be hidden keeps its outline. */
  onlyHidden?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-slot="page-outlines"
      className="pointer-events-none absolute inset-0"
    >
      {segments.map((segment) => {
        const [x = 0, y = 0, width = 0, height = 0] = segment.box;
        const hidden = segment.flags.some((flag) => flag.flag === "hidden");
        if (onlyHidden && !hidden) return null;
        const rotated = segment.flags.some((flag) => flag.flag === "rotated");
        return (
          <span
            key={segment.id}
            className="dx-pdf-outline"
            data-hidden={hidden ? "true" : undefined}
            data-rotated={rotated ? "true" : undefined}
            style={{
              left: percent(x),
              top: percent(y),
              width: percent(width),
              height: percent(height),
            }}
          />
        );
      })}
    </div>
  );
}
