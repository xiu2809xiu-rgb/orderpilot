import {
  classifiedDocumentTypeSchema,
  DOCUMENT_SEARCH_MIN,
  documentStateSchema,
  singaporeDate,
  type DocumentSearch,
} from "@orderpilot/shared";
import { z } from "zod";
import type {
  SparkDocumentFind,
  SparkPaper,
} from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import type { FoundSource, SparkFinding } from "../spark-findings.js";
import { cut } from "./spark-tool-results.js";

// What a search of the person's uploads hands the model, and what it hands the
// run for the app to list (ADR 0133). As with every result of Spark's tools,
// each field that is kept is named here, and the offline mock reads the result
// back through its schema.

/** Room for any real PO, order or part number. A longer text in its place is somebody's mistake, or their trick. */
const NUMBER_CUT = 40;

const filed = z.string().nullable();

const paperSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: classifiedDocumentTypeSchema.nullable(),
  documentNo: filed,
  poNo: filed,
  company: filed,
  customerNo: filed,
  documentDate: filed,
  state: documentStateSchema,
  orderNo: filed,
  /** The part numbers it was found by. */
  foundParts: z.array(z.string()),
  /** The day it came in, in Singapore. */
  uploadedOn: z.string(),
  /** True until a person has confirmed what is filed about it. */
  readByAi: z.boolean(),
});

export const foundResultSchema = z.union([
  z.object({
    found: z.literal(true),
    /** How many match in all, which can be more than are given. */
    matched: z.int(),
    /** True when no upload fits all that was searched for, and these only come close. */
    close: z.boolean(),
    documents: z.array(paperSchema),
  }),
  z.object({
    found: z.literal(false),
    message: z.string(),
    /** How many uploads there were to look through. */
    lookedThrough: z.int(),
    /** How many of them are still being read, so that nothing is filed about them yet. */
    beingRead: z.int(),
    /** How many have no number, company or date on file until a person confirms what kind they are. */
    typeNotConfirmed: z.int(),
  }),
  z.object({
    found: z.literal(false),
    refused: z.literal(true),
    message: z.string(),
  }),
]);
export type FoundResult = z.infer<typeof foundResultSchema>;

export const NO_MATCHING_UPLOAD = "None of your uploads matches that.";
export const NO_UPLOAD_AT_ALL =
  "You have no upload that I can look through. I see only your own, and only those stated to be synthetic demo data.";
export const MAY_NOT_SEARCH_UPLOADS =
  "Your role may not see prices, so I cannot look through uploads for you.";

const number = (text: string | null): string | null =>
  text === null ? null : cut(text, NUMBER_CUT);

const nameOf = (paper: SparkPaper): string => cut(paper.name) || "upload";

const paperOf = (paper: SparkPaper): z.infer<typeof paperSchema> => ({
  id: paper.id,
  name: nameOf(paper),
  type: paper.type,
  documentNo: number(paper.documentNo),
  poNo: number(paper.poNo),
  company: paper.company === null ? null : cut(paper.company),
  customerNo: number(paper.customerNo),
  documentDate: paper.documentDate,
  state: paper.state,
  orderNo: number(paper.orderNo),
  foundParts: paper.foundParts.map((part) => cut(part, NUMBER_CUT)),
  uploadedOn: singaporeDate(paper.uploadedAt),
  readByAi: paper.readByAi,
});

const bare = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Whether a word of the search stands in a number, whatever its marks: "c0036" in C-0036. */
const isSearchedFor = (no: string | null, search = ""): no is string =>
  no !== null &&
  search
    .split(/\s+/)
    .map(bare)
    .some(
      (word) => word.length >= DOCUMENT_SEARCH_MIN && bare(no).includes(word),
    );

const sourceOf = (
  paper: SparkPaper,
  search: string | undefined,
  close: boolean,
): FoundSource => {
  const filed = paperOf(paper);
  const { id, name, type, documentNo, poNo, company, foundParts, readByAi } =
    filed;
  const { customerNo, orderNo } = filed;
  return {
    kind: "document",
    id,
    label: `Document ${name}`,
    found: {
      name,
      type,
      documentNo,
      poNo,
      company,
      foundParts,
      ...(search === undefined ? {} : { search }),
      ...(isSearchedFor(customerNo, search) ? { customerNo } : {}),
      ...(isSearchedFor(orderNo, search) ? { orderNo } : {}),
      close,
      readByAi,
    },
  };
};

/**
 * One search: what the model reads of it, and what the run keeps. A refusal
 * leaves nothing to keep. The upload page is a part of the demo, so somebody
 * with no upload is led there only from a demo sign-in.
 */
export function foundOutputOf(
  answer: SparkDocumentFind,
  asked: DocumentSearch,
  { demo }: Pick<DocumentActor, "demo">,
): { readonly result: FoundResult; readonly finding: SparkFinding | null } {
  switch (answer.kind) {
    case "refused":
      return {
        result: {
          found: false,
          refused: true,
          message: MAY_NOT_SEARCH_UPLOADS,
        },
        finding: null,
      };
    case "nothing": {
      const none = answer.documents === 0;
      const toUpload = demo ? "upload" : null;
      return {
        result: {
          found: false,
          message: none ? NO_UPLOAD_AT_ALL : NO_MATCHING_UPLOAD,
          lookedThrough: answer.documents,
          beingRead: answer.reading,
          typeNotConfirmed: answer.typeOpen,
        },
        finding: {
          asked,
          papers: [],
          matched: 0,
          ifNothing: none ? toUpload : "documents",
        },
      };
    }
    case "found": {
      const { papers, matched, close } = answer;
      return {
        result: {
          found: true,
          matched,
          close,
          documents: papers.map(paperOf),
        },
        finding: {
          asked,
          papers: papers.map((paper) => sourceOf(paper, asked.search, close)),
          matched,
          ifNothing: "documents",
        },
      };
    }
  }
}
