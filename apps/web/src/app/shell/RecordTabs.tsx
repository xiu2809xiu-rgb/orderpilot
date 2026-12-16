import { useRecordTabs } from "@/stores/recordTabs";
import RecordTabStrip from "./RecordTabStrip";
import { useRecordTabSync } from "./useRecordTabSync";

/**
 * Keeps the open records in step with the page, and shows the strip under the
 * top bar once two or more records are open. One record needs no strip, since the
 * page's own title names it, so below two it renders nothing at all. The sync
 * hook still runs, so the single record is remembered for when a second opens.
 */
export function RecordTabs() {
  const record = useRecordTabSync();
  const open = useRecordTabs((state) => state.tabs.length >= 2);
  if (!open) return null;
  return <RecordTabStrip activeKey={record?.key} />;
}
