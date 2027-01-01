import type { SprRow } from "@orderpilot/shared";

/** The page of one SPR. */
export const sprPath = (recordNo: string): string =>
  `/sprs/${encodeURIComponent(recordNo)}`;

/**
 * Where an SPR opens, or undefined for one without a page: a draft gets its
 * page with the form that writes it (#156), and a void one never left it.
 */
export const sprPageOf = ({
  recordNo,
  state,
}: Pick<SprRow, "recordNo" | "state">): string | undefined =>
  state === "draft" || state === "void" ? undefined : sprPath(recordNo);

/** The list with the SPRs that wait for an approver. */
export const WAITING_SPRS = "/sprs?state=with-approvers";

/** What counts them for the menu: the stored ones, because a number there is work (ADR 0036). */
export const WAITING_SPRS_API = `${WAITING_SPRS}&source=stored`;
