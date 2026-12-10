import type { ReactNode, Ref } from "react";
import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * One section of a screen: a title and a body. It is a glass card. `work`
 * marks a section that holds a table or a form: it is kept as opaque as text
 * needs.
 */
export function Section({
  title,
  intro,
  children,
  className,
  work = false,
  id,
  headingRef,
}: {
  /** An anchor the contents of a long screen can jump to. */
  id?: string;
  /** Lets a screen move focus to the heading, for example when the section takes the place of a button that was pressed. */
  headingRef?: Ref<HTMLHeadingElement>;
  title: string;
  intro?: string;
  children: ReactNode;
  className?: string;
  work?: boolean;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        "dx-card dx-section min-w-0 scroll-mt-4",
        work && "dx-card-work",
        className,
      )}
    >
      <header className="dx-section-head">
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={cn(
            "dx-section-title text-trim-start",
            // Only a heading that can take focus needs a ring. It has an offset
            // because the trimmed box starts at the capitals, so the ring would
            // sit flush on them.
            headingRef &&
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          )}
        >
          {title}
        </h2>
      </header>
      <div className="dx-section-body">
        {intro ? <p className="dx-section-intro">{intro}</p> : null}
        {children}
      </div>
    </section>
  );
}
