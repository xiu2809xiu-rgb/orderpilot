/** What a record's page says first, in large text, and the one quiet line under it. */
export interface RecordLead {
  sentence: string;
  /** Red for what is late or short, amber for what is low, and ink for the rest. */
  tone: "late" | "low" | "calm";
  /** What the sentence does not say, or null when it says it all. */
  note: string | null;
}
