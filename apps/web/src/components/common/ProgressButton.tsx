import { Check, LoaderCircle } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { iconEdge } from "@/lib/iconEdge";
import { cn } from "@/lib/utils";
import type { Progress } from "./useProgress";
import { sayWorking } from "./workStatus";
import "./progress-button.css";

/** Whether a component, which is an icon in a button, comes before the words. */
function startsWithIcon(children: ReactNode): boolean {
  const [first] = Children.toArray(children);
  if (!isValidElement<{ children?: ReactNode }>(first)) return false;
  if (first.type === Fragment) return startsWithIcon(first.props.children);
  return typeof first.type !== "string";
}

/**
 * A button that stores or sends something. While that runs it shows a ring, and
 * for a moment afterwards a tick, both in the place of its icon, or of its words
 * when it has none. It keeps its colour, its width and its name, and the keyboard
 * stays on it. A second press does nothing until the first has ended.
 *
 * `useProgress` works out `progress`. The words of the button never say that it
 * is working: the ring does, and a screen reader hears it from the Toaster.
 */
export function ProgressButton({
  progress,
  children,
  className,
  onClick,
  "aria-disabled": off,
  ...props
}: Omit<ComponentProps<typeof Button>, "asChild"> & { progress: Progress }) {
  const working = progress === "working";
  useEffect(() => (working ? sayWorking() : undefined), [working]);
  const shown = progress !== "idle";

  return (
    <Button
      {...props}
      data-icon-edge={iconEdge(children)}
      data-progress={shown ? progress : undefined}
      aria-busy={working || undefined}
      aria-disabled={working || off}
      className={cn(
        className,
        shown && (startsWithIcon(children) ? "pg-for-icon" : "pg-over-words"),
      )}
      onClick={(event) => {
        // The button may be the one that sends a form, also by Enter in a field.
        if (working) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {shown ? (
        // Its own key, so that the tick comes in as the ring did.
        <span key={progress} aria-hidden="true" className="pg-mark">
          {working ? (
            <LoaderCircle className="motion-safe:animate-spin" />
          ) : (
            <Check className="pg-tick" />
          )}
        </span>
      ) : null}
      {children}
    </Button>
  );
}
