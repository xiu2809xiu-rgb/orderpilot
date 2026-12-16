import { Ellipsis, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ExportRun } from "./useExport";

/** What Print needs from `usePrint`, and the words for its item. */
export interface MorePrint {
  label: string;
  start: () => Promise<void>;
  running: boolean;
  /** How far a running print has got, in words. */
  preparing: string;
}

interface MoreMenuProps {
  /** Absent when the list has no export. */
  exporter?: ExportRun | undefined;
  /** True when the export holds only the rows on screen, which the menu says. */
  pageOnly?: boolean;
  print?: MorePrint | undefined;
  /** Why no item can run yet. The items stay in the menu and say so. */
  blocked?: string | undefined;
  /** Hides the trigger but keeps the hooks' owner, and any running work, alive. */
  hidden?: boolean;
}

const BLOCKED_ITEM =
  "aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:focus:text-muted-foreground";

/**
 * The "More" menu of a list's toolbar: Export as CSV, Export as Excel and
 * Print. It is never disabled. An item that cannot run yet stays in the
 * Arrow-key order with `aria-disabled`, so a screen reader can find it, and
 * the label at the top of the menu says why.
 *
 * The component that calls `useExport` and `usePrint` must stay mounted:
 * Radix unmounts closed content, and a print in progress is cancelled when
 * its hook's owner unmounts.
 */
export function MoreMenu({
  exporter,
  pageOnly = false,
  print,
  blocked,
  hidden = false,
}: MoreMenuProps) {
  const { t } = useTranslation("components");
  const noteId = useId();
  if (!exporter && !print) return null;

  const note =
    blocked ?? (exporter && pageOnly ? t("table.exportPageNote") : "");
  const printBlocked = Boolean(blocked) || Boolean(print?.running);
  const guard = (run: () => void) => (event: Event) => {
    if (blocked) event.preventDefault();
    else run();
  };

  return (
    <>
      <div hidden={hidden} className={hidden ? undefined : "contents"}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <Ellipsis aria-hidden="true" />
              {t("table.more")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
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
                <DropdownMenuItem
                  aria-disabled={blocked ? true : undefined}
                  aria-describedby={blocked ? noteId : undefined}
                  className={BLOCKED_ITEM}
                  onSelect={guard(() => void exporter.run("csv"))}
                >
                  <FileText aria-hidden="true" />
                  {t("table.exportCsv")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  aria-disabled={blocked ? true : undefined}
                  aria-describedby={blocked ? noteId : undefined}
                  className={BLOCKED_ITEM}
                  onSelect={guard(() => void exporter.run("xlsx"))}
                >
                  <FileSpreadsheet aria-hidden="true" />
                  {t("table.exportExcel")}
                </DropdownMenuItem>
              </>
            ) : null}
            {exporter && print ? <DropdownMenuSeparator /> : null}
            {print ? (
              <DropdownMenuItem
                aria-disabled={printBlocked ? true : undefined}
                aria-describedby={blocked ? noteId : undefined}
                className={BLOCKED_ITEM}
                onSelect={(event) => {
                  if (printBlocked) event.preventDefault();
                  else void print.start();
                }}
              >
                <Printer aria-hidden="true" />
                {print.running ? print.preparing : print.label}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {exporter?.failed ? (
        <span role="alert" className="lp-tool-note text-sm text-destructive">
          {exporter.message}
        </span>
      ) : (
        <span role="status" className="sr-only">
          {exporter?.message}
        </span>
      )}
      <span
        role="status"
        className={cn(
          print?.running && "lp-tool-note text-sm text-muted-foreground",
          !print?.running && "sr-only",
        )}
      >
        {print?.preparing}
      </span>
    </>
  );
}
