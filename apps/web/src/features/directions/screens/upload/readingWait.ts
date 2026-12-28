import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import type { Sending } from "./useDocumentUpload";

/** What is being done with a document while a person waits for it, and how far that is. */
export interface DocumentWait {
  /** Its words are in wait.now. */
  doing:
    | "send"
    | "store"
    | "turn"
    | "text"
    | "picture"
    | "pages"
    | "type"
    | "fields";
  /** How many of its steps are done, and how many it has. */
  done: number;
  steps: number;
  /** How much of the step under way is done, from 0 to 1, where that is known. */
  share: number;
  /** What that share is made of, where there is more to say than the step. */
  count: { of: "bytes" | "pages"; now: number; total: number } | null;
  /** False while nobody works on it yet. */
  running: boolean;
}

/** Stored, its text, its type and its fields: the server lists the same four while it reads. */
const STEPS = 4;

/** All bytes have left, but the file is not stored until the server says so. */
const ALL_BUT_STORED = 0.95;

/** The file on its way up. */
export function waitOfSending({ size, sent }: Sending): DocumentWait {
  const all = sent >= size;
  return {
    doing: all ? "store" : "send",
    done: 0,
    steps: STEPS,
    share: all ? ALL_BUT_STORED : Math.min(sent / size, ALL_BUT_STORED),
    count: all ? null : { of: "bytes", now: sent, total: size },
    running: true,
  };
}

/** A stored document that is being read, from the steps as the server lists them. */
export function waitOfReading({
  steps,
  vision,
}: Pick<DocumentsRead200Data, "steps" | "vision">): DocumentWait {
  const active = steps.find((step) => step.state === "active")?.key;
  const wait: DocumentWait = {
    doing: "turn",
    done: steps.filter((step) => step.state === "done").length,
    steps: steps.length,
    share: 0,
    count: null,
    running: active !== undefined,
  };
  if (active === "type" || active === "fields") {
    return { ...wait, doing: active };
  }
  if (active !== "read") return wait;
  if (!vision) return { ...wait, doing: "text" };
  // A photo or a scan: a model reads its pictures one after the other.
  const { pagesRead, pagesTotal } = vision;
  if (pagesTotal < 2) return { ...wait, doing: "picture" };
  return {
    ...wait,
    doing: "pages",
    share: pagesRead / pagesTotal,
    count: {
      of: "pages",
      now: Math.min(pagesRead + 1, pagesTotal),
      total: pagesTotal,
    },
  };
}
