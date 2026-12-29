import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * One short line of a list on Home: the thing itself, which is the link, when,
 * and what tells it apart from the next one. The whole line is the link's
 * target, so a finger or a mouse need not find the words.
 */
export function HomeLine({
  to,
  title,
  when,
  meta,
  detail,
  taskId,
  orderNo,
}: {
  /** Where the line leads. Left out for a line that is only to be read. */
  to?: string;
  title: string;
  /** When it is due or happened, or how it stands. */
  when: ReactNode;
  /** Which one it is: its number, and what else tells it apart. */
  meta?: ReactNode;
  /** A second line, for a value that is a sentence of its own. */
  detail?: ReactNode;
  /** The task the line is about: the focus finds its way back by it. */
  taskId?: string;
  orderNo?: string | null;
}) {
  return (
    <li className="home-entry home-line">
      <span className="home-line-title">
        {to ? (
          <Link
            to={to}
            className="home-line-link"
            data-task-id={taskId}
            data-order={orderNo ?? undefined}
          >
            {title}
          </Link>
        ) : (
          title
        )}
      </span>
      <span className="home-line-when">{when}</span>
      {meta ? <span className="home-line-meta">{meta}</span> : null}
      {detail ? <span className="home-line-detail">{detail}</span> : null}
    </li>
  );
}
