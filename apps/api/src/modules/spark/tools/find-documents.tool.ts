import { z } from "zod";
import { defineReadOnlyTool } from "../../ai/domain/read-only-tool.js";
import type { DocumentSparkReadService } from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import type { SparkRun } from "../spark-run.js";
import { MAX_DOCUMENTS, documentsOutputOf } from "./spark-tool-results.js";

export const FIND_DOCUMENTS = "find_documents";

const inputSchema = z.object({
  limit: z
    .int()
    .min(1)
    .max(MAX_DOCUMENTS)
    .optional()
    .describe(
      `How many of the newest uploads to list, at most ${String(MAX_DOCUMENTS)}. Five if left out.`,
    ),
  status: z
    .enum(["READ", "NEEDS_REVIEW", "CONFIRMED", "UNSUPPORTED", "FAILED"])
    .optional()
    .describe("Only uploads in this state."),
});

/**
 * The asking person's own newest uploads: a name, a state, a page count. It
 * returns no field and no text, so it adds no chip. `actor` is the whole scope
 * of the person (account, demo session, role) and has no default: a tool made
 * without it does not compile, because the tool context alone cannot tell two
 * demo visitors of one role apart.
 */
export function findDocumentsTool(
  documents: DocumentSparkReadService,
  run: SparkRun,
  actor: DocumentActor,
) {
  return defineReadOnlyTool({
    name: FIND_DOCUMENTS,
    description: `Lists the newest uploads of the person asking, up to ${String(MAX_DOCUMENTS)}: each with its id, name, state and page count. It never shows another person's upload, and it leaves out an upload that was not stated to be synthetic demo data. Use the id with get_document.`,
    permission: "documents.read",
    inputSchema,
    async execute(input, context) {
      const output = documentsOutputOf(
        await documents.list(
          actor,
          { limit: input.limit ?? 5, status: input.status },
          context.traceId,
        ),
      );
      run.addSources(output.sources);
      return output.result;
    },
  });
}
