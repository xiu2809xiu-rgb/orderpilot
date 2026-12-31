import {
  Ellipsis,
  FileSpreadsheet,
  FileText,
  Printer,
  type LucideIcon,
} from "lucide-react";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MenuAction } from "./MenuAction";
import type { ExportRun } from "./useExport";

/** What Print needs from `usePrint`, and the words for its item. */
export interface MorePrint {
  label: string;
  start: () => Promise<void>;
  running: boolean;
}

/** Something of the page's own that is done with the list as a whole and opens a dialog. */
export interface MoreExtra {
  label: string;
  icon: LucideIcon;
  onRun: () => void;
}

interface MoreMenuProps {
  /** Absent when the list has no export. */
  exporter?: ExportRun | undefined;
  /** True when the export holds only the rows on screen, which the menu says. */
  pageOnly?: boolean;
  print?: MorePrint | undefined;
  extra?: MoreExtra | undefined;
  /** Why the rows cannot be taken away yet. The items stay in the menu and say so. */
  blocked?: string | undefined;
  /** Hides the trigger but keeps the hooks' owner, and any running work, alive. */
  hidden?: boolean;
}

/**
 * The "More" menu of a list's toolbar: Export as CSV, Export as Excel and
 * Print. It is never disabled. An item that cannot run yet stays in it, and
 * the label at the top of the menu says why; one that is running stays off
 * until it has ended, and the corner of the page says how far it is.
 *
 * The component that calls `usePrint` must stay mounted: Radix unmounts closed
 * content, and a print in progress is cancelled when its hook's owner unmounts.
 *
 * What the page adds needs none of the rows, so it is never held back.
 */
export function MoreMenu({
  exporter,
  pageOnly = false,
  print,
  extra,
  blocked,
  hidden = false,
}: MoreMenuProps) {
  const { t } = useTranslation("components");
  const noteId = useId();
  const chosen = useRef<(() => void) | null>(null);
  if (!exporter && !print && !extra) return null;

  const note =
    blocked ?? (exporter && pageOnly ? t("table.exportPageNote") : "");
  const reasonId = blocked ? noteId : undefined;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" data-tool="more" hidden={hidden}>
          <Ellipsis aria-hidden="true" />
          {/* A box of its own: a narrow toolbar hides the word from the eye and keeps the name. */}
          <span>{t("table.more")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={() => {
          // The menu gives the focus back to its button right after this. A
          // dialog opens once that is done, so that it finds the way back too.
          const run = chosen.current;
          chosen.current = null;
          if (run) queueMicrotask(run);
        }}
      >
        {note ? (
          <DropdownMenuLabel
            id={noteId}
            className="text-xs font-normal text-muted-foreground"
          >
            {note}
          </DropdownMenuLabel>
        ) : null}
        {exporter ? (
          <>
            <MenuAction
              off={Boolean(blocked) || exporter.running}
              reasonId={reasonId}
              onRun={() => void exporter.run("csv")}
            >
              <FileText aria-hidden="true" />
              {t("table.exportCsv")}
            </MenuAction>
            <MenuAction
              off={Boolean(blocked) || exporter.running}
              reasonId={reasonId}
              onRun={() => void exporter.run("xlsx")}
            >
              <FileSpreadsheet aria-hidden="true" />
              {t("table.exportExcel")}
            </MenuAction>
          </>
        ) : null}
        {exporter && print ? <DropdownMenuSeparator /> : null}
        {print ? (
          <MenuAction
            off={Boolean(blocked) || print.running}
            reasonId={reasonId}
            onRun={() => void print.start()}
          >
            <Printer aria-hidden="true" />
            {print.label}
          </MenuAction>
        ) : null}
        {extra && (exporter || print) ? <DropdownMenuSeparator /> : null}
        {extra ? (
          <MenuAction
            off={false}
            onRun={() => {
              chosen.current = extra.onRun;
            }}
          >
            <extra.icon aria-hidden="true" />
            {extra.label}
          </MenuAction>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
