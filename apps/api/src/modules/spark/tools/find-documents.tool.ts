import { documentSearchSchema } from "@orderpilot/shared";
import { z } from "zod";
import { defineReadOnlyTool } from "../../ai/domain/read-only-tool.js";
import {
  SPARK_FOUND_MAX,
  type DocumentSparkReadService,
} from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import type { SparkRun } from "../spark-run.js";
import { foundOutputOf } from "./spark-found-results.js";

export const FIND_DOCUMENTS = "find_documents";

const filters = documentSearchSchema.shape;

/** A model that has to fill in every field leaves an empty text in the ones it does not mean. */
const given = z
  .string()
  .trim()
  .transform((text) => (text === "" ? undefined : text));

// The filters of the Documents page, so that what was searched for opens there.
// Strict, so that a filter which does not exist is refused in words and never
// dropped: the answer would then speak of a search that was not made.
const inputSchema = z
  .strictObject({
    search: given
      .pipe(filters.search)
      .optional()
      .describe(
        "What the person named, in their own words: a company, a PO number, a part number, an order number, the paper's own number or a file name, such as: PO 4500123 Quillon. Every word has to fit, so leave out the kind, the state and the dates.",
      ),
    type: filters.type.describe(
      "The kind of paper. SALES_INVOICE leaves out proforma invoices.",
    ),
    state: filters.state.describe(
      "needs_review is what still waits for a person's check.",
    ),
    documentDateFrom: given
      .pipe(filters.documentDateFrom)
      .optional()
      .describe(
        "The first day printed on the paper, as YYYY-MM-DD. Not the day it was uploaded.",
      ),
    documentDateTo: given
      .pipe(filters.documentDateTo)
      .optional()
      .describe("The last day printed on the paper, as YYYY-MM-DD."),
  })
  .superRefine(({ documentDateFrom: from, documentDateTo: to }, context) => {
    if (from === undefined || to === undefined || from <= to) return;
    context.addIssue({
      code: "custom",
      path: ["documentDateTo"],
      message: "documentDateTo is before documentDateFrom.",
    });
  });

/**
 * Finds the asking person's own uploads as the Documents page does (ADR 0133):
 * a company, a number or a part number that is mistyped still brings what comes
 * close. The app lists what was found, so the model never has to. `actor` is
 * the whole scope of the person (account, demo session, role) and has no
 * default: a tool made without it does not compile, because the tool context
 * alone cannot tell two demo visitors of one role apart.
 */
export function findDocumentsTool(
  documents: DocumentSparkReadService,
  run: SparkRun,
  actor: DocumentActor,
) {
  return defineReadOnlyTool({
    name: FIND_DOCUMENTS,
    description: `Finds the person's own uploads by what is filed about them: company, PO number, part numbers, order, kind, state and printed date. With nothing given it lists the newest. It returns the first ${String(SPARK_FOUND_MAX)} and how many match. close means that no upload fits all that you searched for, and that these only come close. The app lists them under your answer with their number, kind and company, says how many there are, and after more than one search also what each was for. It does not search the words on their pages: get_document reads one, by its id. It never shows another person's upload, nor one that was not stated to be synthetic demo data.`,
    permission: "documents.read",
    inputSchema,
    async execute(input, context) {
      const { result, finding } = foundOutputOf(
        await documents.find(actor, input, context.traceId),
        input,
        actor,
      );
      if (finding !== null) run.addFinding(finding);
      return result;
    },
  });
}
