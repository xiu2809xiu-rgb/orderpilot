import type { ReactNode } from "react";

/**
 * The one large thing of a part: what it is in a sentence, the few facts that
 * go with it, and its one button. Everything else on Home is a short line.
 */
export function HomeLead({
  sentence,
  facts,
  action,
}: {
  sentence: ReactNode;
  facts?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div>
      {/* It takes focus by script only, when a finished task leaves nothing to press. */}
      <p className="home-lead" data-home-lead tabIndex={-1}>
        {sentence}
      </p>
      {facts ? <div className="home-facts">{facts}</div> : null}
      {action ? <div className="mt-4 flex">{action}</div> : null}
    </div>
  );
}
