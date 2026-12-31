/**
 * Runs jobs one after another, in the order they were asked for. A job that
 * fails lets the next one go on: each says for itself what its failure means.
 */
export function inTurn() {
  let last: Promise<void> = Promise.resolve();
  return (job: () => Promise<void>): void => {
    last = last.then(job).catch(() => undefined);
  };
}

export type InTurn = ReturnType<typeof inTurn>;
