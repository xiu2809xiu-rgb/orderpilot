import { CircleCheck, FlaskConical, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProgressBar } from "@/components/common";
import { Button } from "@/components/ui/button";
import { FileType } from "@/components/kit/FileType";
import { sizeText } from "@/lib/sizeText";
import type { UploadRow } from "./useUploads";

/** What the preview will do with a ready file, said before any reading starts. */
export type SampleNote =
  | { kind: "sample"; document: string }
  | { kind: "later" }
  | { kind: "image" }
  | { kind: "sheet" }
  | { kind: "none" };

const NOTE_KEY = {
  later: "files.notRead",
  image: "files.image",
  sheet: "files.sheet",
  none: "files.noSample",
} as const;

/**
 * One file the person added: its icon, name and size, a progress bar while the
 * browser reads it, then "Ready". Every row can be removed. A file that was
 * refused has no row: its reason is a message of its own (RefusedNotes).
 */
export function FileRow({
  row,
  sample,
  onRemove,
}: {
  row: UploadRow;
  /** Shown under the file; null while it is still being checked. */
  sample: SampleNote | null;
  onRemove: (id: number) => void;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <li
      className="flex items-center gap-3 border border-border bg-card px-3 py-2.5"
      style={{ borderRadius: "var(--radius-control)" }}
    >
      <FileType name={row.name} size={32} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="fs-14 truncate font-medium text-foreground">
            {row.name}
          </span>
          <span className="numeral fs-12 shrink-0 text-muted-foreground">
            {sizeText(t, row.size)}
          </span>
        </div>
        {row.status === "reading" ? (
          <ProgressBar
            label={t("files.progress", { name: row.name })}
            value={row.progress * 100}
          />
        ) : null}
        {row.status === "ready" ? (
          <p className="fs-14 flex items-center gap-1.5 text-success">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            {t("files.ready")}
            <span className="text-muted-foreground">
              {t("files.readyNote")}
            </span>
          </p>
        ) : null}
        {sample ? (
          <p
            className={`fs-14 flex items-center gap-1.5 ${sample.kind === "sample" ? "font-medium text-foreground" : "text-muted-foreground"}`}
          >
            <FlaskConical aria-hidden="true" className="size-3.5" />
            {sample.kind === "sample"
              ? t("files.sample", { document: sample.document })
              : t(NOTE_KEY[sample.kind])}
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("files.remove", { name: row.name })}
        data-remove=""
        onClick={() => {
          onRemove(row.id);
        }}
        className="shrink-0 pointer-coarse:size-11"
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  );
}
