import {
  SPARK_MAX_OPENS,
  sparkPlaceSchema,
  sparkSourceSchema,
  type SparkPlace,
  type SparkPlaceName,
  type SparkSource,
  type SparkStep,
} from "@orderpilot/shared";

/** The most chips and steps one answer keeps: a row of a table is not a source of its own beyond this. */
const MAX_SOURCES = 20;
const MAX_STEPS = 40;
/**
 * The most pages of one document an answer keeps as chips. Without it a model
 * that asks for page after page would fill the cap of 20 and crowd out the
 * orders and items the same answer looked at.
 */
const MAX_PAGES_PER_DOCUMENT = 3;

/**
 * What ONE question's tools did, collected on the server. A run is made for
 * each question and handed to the tools made for it, so it can never be shared
 * between two people or two questions. The model writes the prose and nothing
 * else: the sources and the steps of an answer come from here, never from its
 * words.
 *
 * The places are what Spark offers to open (ADR 0108), each built by the tool
 * from a record it read.
 *
 * The sources are what the tools returned, which is what Spark looked at, not
 * proof that the prose used them. Steps come from the gateway's own report of
 * each tool call, so a refused call is in them even though its tool never ran.
 */
export class SparkRun {
  private readonly sourceList: SparkSource[] = [];
  private readonly stepList: SparkStep[] = [];
  private readonly placeList: SparkPlace[] = [];

  /**
   * Adds what a tool looked at, once per record (and, for a document, once per
   * page). A source that does not fit the contract is dropped here, before it
   * is stored: one bad page number must never make the stored answer unreadable.
   */
  addSources(sources: readonly SparkSource[]): void {
    for (const candidate of sources) {
      if (this.sourceList.length >= MAX_SOURCES) return;
      const checked = sparkSourceSchema.safeParse(candidate);
      if (!checked.success) continue;
      const source = checked.data;
      const known = this.sourceList.some(
        (have) =>
          have.kind === source.kind &&
          have.id === source.id &&
          have.page === source.page,
      );
      if (known) continue;
      if (
        source.page !== undefined &&
        this.pagesOf(source) >= MAX_PAGES_PER_DOCUMENT
      ) {
        continue;
      }
      this.sourceList.push(source);
    }
  }

  private pagesOf(source: SparkSource): number {
    return this.sourceList.filter(
      (have) =>
        have.kind === source.kind &&
        have.id === source.id &&
        have.page !== undefined,
    ).length;
  }

  /**
   * Keeps a place to offer: once each, at most three, and only one that fits
   * the contract. "full" and "invalid" tell the tool there is no button.
   */
  addPlace(candidate: SparkPlace): "kept" | "full" | "invalid" {
    const checked = sparkPlaceSchema.safeParse(candidate);
    if (!checked.success) return "invalid";
    const place = checked.data;
    const known = this.placeList.some(
      (have) =>
        have.place === place.place &&
        have.id === place.id &&
        have.tab === place.tab &&
        have.section === place.section &&
        have.page === place.page,
    );
    if (known) return "kept";
    if (this.placeList.length >= SPARK_MAX_OPENS) return "full";
    this.placeList.push(place);
    return "kept";
  }

  /** Whether a button for this record could still be kept, or one is there already. */
  hasRoomFor(place: SparkPlaceName, id: string | undefined): boolean {
    return (
      this.placeList.length < SPARK_MAX_OPENS ||
      this.placeList.some((have) => have.place === place && have.id === id)
    );
  }

  noteStep(step: SparkStep): void {
    if (this.stepList.length < MAX_STEPS) this.stepList.push(step);
  }

  get sources(): readonly SparkSource[] {
    return this.sourceList;
  }

  get opens(): readonly SparkPlace[] {
    return this.placeList;
  }

  get steps(): readonly SparkStep[] {
    return this.stepList;
  }

  /**
   * Whether one of OUR tools was refused and never ran afterwards. A refusal
   * the model got round (it sent bad arguments, then good ones) is a recovery.
   * One it did not, such as a role that may not use the tool, means the answer
   * was written without what the person asked for, so it is not kept as one.
   * A name the model made up is not one of ours and does not count.
   */
  hasUnresolvedRefusal(toolNames: readonly string[]): boolean {
    return this.stepList.some(
      (step, index) =>
        step.status === "refused" &&
        toolNames.includes(step.tool) &&
        !this.stepList
          .slice(index + 1)
          .some((later) => later.tool === step.tool && later.status === "ran"),
    );
  }
}
