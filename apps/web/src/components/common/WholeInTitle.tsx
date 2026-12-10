import type { ReactNode } from "react";

/**
 * A title with one part that must not break across lines, such as the number
 * in "Sales order SO-20261126-0012": the line may break before it, never at a
 * hyphen inside it. A title that does not hold the part is returned as it is.
 */
export function WholeInTitle({
  title,
  whole,
}: {
  title: string;
  whole: string | undefined;
}): ReactNode {
  const at = whole ? title.indexOf(whole) : -1;
  if (!whole || at < 0) return title;
  return (
    <>
      {title.slice(0, at)}
      <span className="whitespace-nowrap">{whole}</span>
      {title.slice(at + whole.length)}
    </>
  );
}
