import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DemoBadge, PageHeader } from "@/components/common";
import { AuditLogTable, type LogTotal } from "./AuditLogTable";
import { ChainCheckCard } from "./ChainCheckCard";
import { EventDetailSheet } from "./EventDetailSheet";
import { useAuditQuery } from "./auditQuery";

/** Area 4's audit viewer: the chain check, the filtered log and one event in full. Read-only. */
export default function AuditPage() {
  const { t } = useTranslation(["audit", "list-page"]);
  const { eventId, openEvent } = useAuditQuery();
  const [total, setTotal] = useState<LogTotal>("waiting");
  return (
    <div className="dx-sheet-wide dx-page">
      <PageHeader
        title={t("title")}
        description={t("description")}
        meta={<DemoBadge kind="synthetic" />}
        waiting={total === "waiting" ? "total" : undefined}
        {...(typeof total === "number" ? { total } : {})}
      />
      <ChainCheckCard />
      <AuditLogTable onTotal={setTotal} />
      <EventDetailSheet
        eventId={eventId}
        onClose={() => {
          openEvent(null);
        }}
      />
    </div>
  );
}
