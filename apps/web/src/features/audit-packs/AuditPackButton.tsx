import { FolderArchive } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { PackSubject } from "./AuditPackDialog";
import { LateAuditPackDialog } from "./LateAuditPackDialog";

/** The audit pack of the record a page is about. A page draws it only where `useMayBuildPack` says so. */
export function AuditPackButton({ subject }: { subject: PackSubject }) {
  const { t } = useTranslation("components");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="pointer-coarse:h-11"
        onClick={() => {
          setOpen(true);
        }}
      >
        <FolderArchive aria-hidden="true" />
        {t("auditPack")}
      </Button>
      <LateAuditPackDialog
        open={open}
        subject={subject}
        onClose={() => {
          setOpen(false);
        }}
      />
    </>
  );
}
