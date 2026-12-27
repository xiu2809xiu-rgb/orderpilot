import type { ReactNode } from "react";

/** A record's number, such as SPR-20261222-0003 or SO-0024. */
const RECORD_NUMBER = /([A-Z]+(?:-\d+)+)/;

/**
 * The sentence with each record number in a box of its own. A browser breaks
 * a line at a hyphen, and on a phone the page's largest text would then have
 * half a number at the end of one line and half at the start of the next.
 */
function withWholeNumbers(sentence: string): ReactNode[] {
  // Split by a pattern with a group: the numbers are at the odd places.
  return sentence.split(RECORD_NUMBER).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="inline-block max-w-full">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * The one large thing of a part: what it is in a sentence, the few facts that
 * go with it, and its one button. Everything else on Home is a short line.
 */
export function HomeLead({
  sentence,
  facts,
  action,
}: {
  sentence: string;
  facts?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div>
      {/* It takes focus by script only, when a finished task leaves nothing to press. */}
      <p className="home-lead" data-home-lead tabIndex={-1}>
        {withWholeNumbers(sentence)}
      </p>
      {facts ? <div className="home-facts">{facts}</div> : null}
      {action ? <div className="mt-4 flex">{action}</div> : null}
    </div>
  );
}
