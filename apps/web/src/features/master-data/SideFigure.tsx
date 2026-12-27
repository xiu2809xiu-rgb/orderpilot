import type { ReactNode } from "react";
import "./record.css";

/** The one other figure of a record's first layer: its name, the figure, and at most one quiet line. */
export function SideFigure({
  label,
  value,
  late = false,
  note,
  children,
}: {
  label: string;
  value: ReactNode;
  /** Draws the figure in red. Its words say why. */
  late?: boolean;
  note?: string | undefined;
  /** What is drawn under the words, such as the bar of a share. */
  children?: ReactNode;
}) {
  return (
    <dl className="rec-side">
      <dt>{label}</dt>
      <dd>
        <p className="rec-side-value" data-late={late || undefined}>
          {value}
        </p>
        {children}
        {note ? <p className="rec-side-note">{note}</p> : null}
      </dd>
    </dl>
  );
}
