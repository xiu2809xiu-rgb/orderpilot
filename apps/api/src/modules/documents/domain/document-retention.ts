export interface RetentionDays {
  /** Days an unconfirmed upload stated to be synthetic is kept. 0: no limit. */
  readonly attested: number;
  /** Days an unconfirmed upload nobody stated to be synthetic is kept. 0: no limit. */
  readonly notAttested: number;
}

/** The moments before which an upload is due for removal; null where the rule is switched off. */
export interface RetentionCutoffs {
  readonly attestedBefore: Date | null;
  readonly notAttestedBefore: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long an upload that is not confirmed is kept (ADR 0090). It is a rule of
 * age only, counted from the moment the upload was stored: an upload created
 * strictly before the cutoff is due, one created exactly at it is not. The
 * confirmed and the deleted are left out by the repository's query and checked
 * again under the row's lock, so a confirm that lands first is never removed.
 */
export class DocumentRetention {
  constructor(private readonly days: RetentionDays) {}

  cutoffs(now: Date): RetentionCutoffs {
    const before = (days: number): Date | null =>
      days === 0 ? null : new Date(now.getTime() - days * DAY_MS);
    return {
      attestedBefore: before(this.days.attested),
      notAttestedBefore: before(this.days.notAttested),
    };
  }

  isDue(
    upload: { readonly attested: boolean; readonly createdAt: Date },
    now: Date,
  ): boolean {
    const { attestedBefore, notAttestedBefore } = this.cutoffs(now);
    const cutoff = upload.attested ? attestedBefore : notAttestedBefore;
    return cutoff !== null && upload.createdAt.getTime() < cutoff.getTime();
  }
}
