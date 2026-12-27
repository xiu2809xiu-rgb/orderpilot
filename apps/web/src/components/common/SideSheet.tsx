import { X } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { tokenSpring } from "@/components/kit/spring";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ScrollRegion } from "./ScrollRegion";
import "./SideSheet.css";

interface SideSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opens it, when it has one: closing gives the keyboard's place back to it. */
  trigger?: ReactNode;
  /** For a panel with no button of its own: says where the keyboard's place goes when it closes. */
  onCloseAutoFocus?: (event: Event) => void;
  /** What stands at the top, beside the close button. It holds the panel's `SheetTitle`. */
  head: ReactNode;
  /** The children hold a `SheetDescription`, which a screen reader says after the title. */
  described?: boolean;
  /** The name of the part that scrolls. */
  region: string;
  /** When it changes, the part that scrolls starts at its top again. */
  regionKey?: string | undefined;
  /** Stays in view under the part that scrolls. */
  foot: ReactNode;
  children: ReactNode;
}

/**
 * A panel beside the page: it floats over the page, which is dimmed, with a gap
 * to every edge of the window and the round corners of a card. Its head and its
 * foot stay, and what is between them scrolls when it has to. It takes the
 * keyboard's place itself when it opens, so a screen reader says its title
 * first and no button in it is marked before anyone pressed a key. Escape, a
 * press on the dimmed page and the cross all close it.
 */
export function SideSheet({
  open,
  onOpenChange,
  trigger,
  onCloseAutoFocus,
  head,
  described = false,
  region,
  regionKey,
  foot,
  children,
}: SideSheetProps) {
  const { t } = useTranslation("common");
  // CSS cannot work a spring out, so the page's own one goes in as a curve and a time.
  const [spring] = useState(tokenSpring);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent
        showCloseButton={false}
        className="side-sheet"
        style={
          {
            "--side-sheet-ease": spring.css,
            "--side-sheet-ms": `${String(spring.ms)}ms`,
          } as CSSProperties
        }
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        {...(described ? {} : { "aria-describedby": undefined })}
      >
        <header className="side-sheet-head">
          <div className="side-sheet-name">{head}</div>
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("shell.close")}
              className="side-sheet-close"
            >
              <X aria-hidden="true" />
            </Button>
          </SheetClose>
        </header>
        <ScrollRegion
          key={regionKey}
          label={region}
          className="side-sheet-body"
        >
          {children}
        </ScrollRegion>
        <footer className="side-sheet-foot">{foot}</footer>
      </SheetContent>
    </Sheet>
  );
}
