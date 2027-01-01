/** The page of one SPR. */
export const sprPath = (recordNo: string): string =>
  `/sprs/${encodeURIComponent(recordNo)}`;

/** The list with the SPRs that wait for an approver. */
export const WAITING_SPRS = "/sprs?state=with-approvers";

/** What counts them for the menu: the stored ones, because a number there is work (ADR 0036). */
export const WAITING_SPRS_API = `${WAITING_SPRS}&source=stored`;
