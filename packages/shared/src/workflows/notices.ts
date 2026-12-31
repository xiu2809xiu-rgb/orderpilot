import { z } from "zod";
import { pageQuerySchema } from "../envelope.js";
import { orderSourceSchema } from "../order-source.js";
import { orderNoSchema } from "./common.js";
import { taskKindSchema } from "./task-kinds.js";

// The bell on every page reads this shape, so it stands apart from the tasks
// and from when each is due: of a module that is used at all, every schema
// comes along into the web app's first load.

export const NOTICE_KINDS = ["REMINDER", "ESCALATION"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** A reminder or an escalation that has really gone out, to this person or their role. */
export const workflowNoticeSchema = z.object({
  id: z.uuid(),
  kind: z.enum(NOTICE_KINDS),
  /** The screen says what this is about, in the reader's language. */
  taskKind: taskKindSchema,
  orderNo: orderNoSchema,
  dueAt: z.iso.datetime(),
  sentAt: z.iso.datetime(),
});
export type WorkflowNotice = z.infer<typeof workflowNoticeSchema>;

export const noticesQuerySchema = pageQuerySchema.extend({
  /** Keeps what went out about stored orders, or about the samples. Leave out for both. */
  source: orderSourceSchema.optional(),
});
export type NoticesQuery = z.infer<typeof noticesQuerySchema>;
