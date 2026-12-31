import {
  AUDIT_PACK_MEDIA_TYPE,
  AUDIT_PACKS_PATH,
  auditPackFileName,
  auditPackScopeSchema,
  type AuditPackContents,
} from "@orderpilot/shared";
import type { TFunction } from "i18next";
import { create } from "zustand";
import { downloadFile } from "@/components/common/data-table/export/download";
import { startWork } from "@/components/common/longWork";
import { toast } from "@/components/common/toast";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { apiClient } from "@/lib/api/instance";
import { describeError } from "@/lib/errors";
import { ArrivingFiles } from "./arrivingFiles";

/** The server stops at 300 MiB of papers. The index and the names come on top of them. */
const MOST_BYTES = 512 * 1_048_576;

/**
 * Whether a pack is on its way. A person has one at a time, on the server too,
 * and it goes on after its dialog has closed, so this stands outside of it.
 */
export const usePackRun = create<{ running: boolean }>()(() => ({
  running: false,
}));

/** What the person can do about it, and the trace id that finds it in the server's log. */
function whyItFailed(
  error: unknown,
  /** Whether some of it was here already. */
  begun: boolean,
  t: TFunction<"audit-packs">,
  tc: TFunction,
): string {
  // Only the limit on requests says how long to wait. This is the other
  // refusal: the person or the server has a pack under way.
  if (
    error instanceof ApiError &&
    error.code === "RATE_LIMITED" &&
    error.retryAfterSeconds === null
  ) {
    return t("failed.busy");
  }
  const { message, traceId } = describeError(error, tc);
  const why =
    begun && error instanceof NetworkError ? t("failed.notWhole") : message;
  return traceId ? `${why} ${tc("errors.traceId")}: ${traceId}` : why;
}

/**
 * Has the pack made and saves it. The corner shows how many of its papers are
 * here and says how it ended, so the person can go on elsewhere meanwhile. When
 * they sign out, the download ends with them.
 */
export async function makePack(
  { scope, files }: Pick<AuditPackContents, "scope" | "files">,
  t: TFunction<"audit-packs">,
  tc: TFunction,
): Promise<void> {
  if (usePackRun.getState().running) return;
  usePackRun.setState({ running: true });
  const work = startWork(t("making"), 1, "papers");
  const arriving = new ArrivingFiles();
  let begun = false;
  try {
    const pack = await apiClient.take(
      { path: AUDIT_PACKS_PATH, request: auditPackScopeSchema },
      scope,
      {
        mediaType: AUDIT_PACK_MEDIA_TYPE,
        maxBytes: MOST_BYTES,
        signal: work.gone,
        onPiece: (piece) => {
          begun = true;
          arriving.add(piece);
          // The index comes last and is none of the papers. A pack can be the
          // index alone, and then there is nothing to count.
          if (files > 0) work.tell(Math.min(arriving.count, files), files);
        },
        isWhole: () => arriving.isWhole,
      },
    );
    // Whoever has signed in since did not ask for it, and may not see all of it.
    if (work.isOver()) return;
    const name = auditPackFileName(scope);
    downloadFile(name, pack, AUDIT_PACK_MEDIA_TYPE);
    toast.done(t("done"), { description: name });
  } catch (error) {
    if (!work.isOver()) {
      toast.failed(t("failed.title"), {
        description: whyItFailed(error, begun, t, tc),
      });
    }
  } finally {
    work.end();
    usePackRun.setState({ running: false });
  }
}
