import { useId, type ReactNode } from "react";

/**
 * One part of Home: its name at the page's left edge and what it holds beside
 * it, with no card round it. On a phone the name stands above. A part is a
 * section of the page with its own heading; a `group` is one of the three
 * parts of the timeline, whose section already has a heading.
 */
export function HomePart({
  title,
  group = false,
  children,
}: {
  title: string;
  group?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  if (group) {
    return (
      <div className="home-part">
        <h3 className="home-label">{title}</h3>
        <div className="min-w-0">{children}</div>
      </div>
    );
  }
  return (
    <section aria-labelledby={id} className="home-part">
      <h2 id={id} className="home-label">
        {title}
      </h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
