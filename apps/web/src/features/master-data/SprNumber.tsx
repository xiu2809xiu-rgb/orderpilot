import type { SprState } from "@orderpilot/shared";
import { RecordLink } from "@/components/common";
import { sprPageOf } from "@/features/sprs/addresses";
import { hasPermission, useSessionStore } from "@/stores/session";

/**
 * An SPR's number, as a link for the roles that may open one. Whoever knows
 * only its number has it from a purchase order, so it was ordered.
 */
export function SprNumber({
  recordNo,
  state = "ordered",
}: {
  recordNo: string | null;
  state?: SprState;
}) {
  const session = useSessionStore((store) => store.session);
  if (!recordNo) return null;
  const page = sprPageOf({ recordNo, state });
  if (!page || !hasPermission(session, "spr.read")) {
    return <span className="font-mono">{recordNo}</span>;
  }
  return (
    <RecordLink
      to={page}
      className="font-mono text-primary underline-offset-4 hover:underline"
    >
      {recordNo}
    </RecordLink>
  );
}
