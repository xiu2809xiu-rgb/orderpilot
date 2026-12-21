import type { DocumentModelRead } from "@orderpilot/shared";
import type { StoredPage } from "../../document.repository.js";

/**
 * The lines a vision model read from pictures, in the order of their ids, for
 * the list "Text the AI read" (ADR 0085). Null when no page was read by a
 * model. The words are the model's transcript, shown beside the picture so that
 * a person can check each against the box: they are never evidence.
 */
export function modelReadOf(
  pages: readonly StoredPage[],
): DocumentModelRead | null {
  const read = pages.filter((page) => page.readBy === "MODEL");
  const first = read[0];
  if (first === undefined) return null;
  const lines = read.flatMap((page) =>
    page.segments.flatMap((segment) => {
      const flag = segment.flags.find((f) => f.flag === "model_read");
      return flag?.flag === "model_read"
        ? [
            {
              segmentId: segment.id,
              page: page.pageNo,
              text: segment.text,
              legibility: flag.legibility,
            },
          ]
        : [];
    }),
  );
  return {
    model: first.readModel ?? "",
    promptVersion: first.readPromptVersion ?? "",
    linesLeftOut: read.reduce((sum, page) => sum + page.linesLeftOut, 0),
    lines,
  };
}
