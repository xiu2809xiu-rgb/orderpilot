import { RecordLink } from "@/components/common";
import { sprPath } from "@/features/sprs/addresses";
import { hasPermission, useSessionStore } from "@/stores/session";

/** An SPR's number, as a link for the roles that may open one. */
export function SprNumber({ recordNo }: { recordNo: string | null }) {
  const session = useSessionStore((state) => state.session);
  if (!recordNo) return null;
  if (!hasPermission(session, "spr.read")) {
    return <span className="font-mono">{recordNo}</span>;
  }
  return (
    <RecordLink
      to={sprPath(recordNo)}
      className="font-mono text-primary underline-offset-4 hover:underline"
    >
      {recordNo}
    </RecordLink>
  );
}
