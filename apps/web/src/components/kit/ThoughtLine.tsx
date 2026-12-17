// Kit: React Bits / ThoughtLine. Licence: MIT with the Commons Clause. Adapted to OrderPilot's tokens.
import { Check, ChevronDown, Sparkles } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { ShinyText } from "./ShinyText";
import "./kit.css";

interface ThoughtLineProps {
  /** What Spark is doing now, for example "Reading the document". */
  label: string;
  /** What the line says once it has settled. */
  doneLabel: string;
  /** What Spark did, in order. Shown when the line is opened. */
  steps?: readonly string[];
  working: boolean;
  /** A ready-made time, for example "3.1 s". The caller formats it. */
  timer?: string;
  /**
   * What the button that opens and closes the steps does. It is the button's
   * description: the button is named by the line it shows.
   */
  toggleHint: string;
  /**
   * The settled line as a secondary mark: the label in the body tier and the
   * timer in the faint tier, both in normal weight, for a place where the
   * answer that follows is what a person reads. Only on a card or a panel.
   */
  quiet?: boolean;
  className?: string;
}

/**
 * A single line that shows what Spark is doing: a spark that breathes and a
 * label that shimmers while it works. When it settles the spark becomes a
 * check, the line says what was done and how long it took, and the steps fold
 * away behind a button that can open them again. The AI shows its work, one
 * line at a time. Under reduced motion nothing breathes or shimmers; the
 * wording alone says it is working.
 */
export function ThoughtLine({
  label,
  doneLabel,
  steps = [],
  working,
  timer,
  toggleHint,
  quiet = false,
  className,
}: ThoughtLineProps) {
  const listId = useId();
  const hintId = useId();
  const [open, setOpen] = useState(working);
  useEffect(() => {
    setOpen(working);
  }, [working]);
  const canOpen = steps.length > 0;

  const line = (
    <>
      <span
        aria-hidden="true"
        className={cn("shrink-0 text-ring", working && "kit-breathe")}
      >
        {working ? (
          <Sparkles className="size-4" />
        ) : (
          <Check className="size-4" />
        )}
      </span>
      {working ? (
        <ShinyText className="fs-14">{label}</ShinyText>
      ) : (
        <span
          className={cn(
            "fs-14",
            quiet ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {doneLabel}
        </span>
      )}
      {timer ? (
        <span
          className={cn(
            "fs-14",
            quiet
              ? "tabular-nums text-faint-foreground"
              : "numeral text-muted-foreground",
          )}
        >
          {timer}
        </span>
      ) : null}
    </>
  );

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {canOpen ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-describedby={hintId}
          onClick={() => {
            setOpen((value) => !value);
          }}
          className="inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-2 self-start rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {line}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
      ) : (
        <div role="status" className="inline-flex items-center gap-2">
          {line}
        </div>
      )}
      {canOpen ? (
        <>
          <span id={hintId} hidden>
            {toggleHint}
          </span>
          <ol
            id={listId}
            hidden={!open}
            className="fs-14 ml-6 flex flex-col gap-1 border-l border-border pl-3 text-muted-foreground"
          >
            {steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}
