import {
  DRAFT_BODY_MAX_LENGTH,
  DRAFT_RECIPIENT_MAX_LENGTH,
  DRAFT_SUBJECT_MAX_LENGTH,
  type Draft,
  type DraftUpdate,
} from "@orderpilot/shared";
import { z } from "zod";
import type { Translate } from "@/lib/translate";

export interface EditorValues {
  recipient: string;
  subject: string;
  body: string;
}

/** The shared limits, said in our words. The server checks the rest. */
export function editorSchema(
  t: Translate,
): z.ZodType<EditorValues, EditorValues> {
  const field = (max: number) =>
    z
      .string()
      .min(1, t("editor.required"))
      .max(max, t("editor.tooLong", { max }));
  return z.object({
    recipient: field(DRAFT_RECIPIENT_MAX_LENGTH),
    subject: field(DRAFT_SUBJECT_MAX_LENGTH),
    body: field(DRAFT_BODY_MAX_LENGTH),
  });
}

/** Only what changed, or null when nothing did: a Save then just closes. */
export function changesOf(
  seen: Draft,
  values: EditorValues,
): Omit<DraftUpdate, "version"> | null {
  const change: Omit<DraftUpdate, "version"> = {};
  if (values.recipient !== seen.recipient) change.recipient = values.recipient;
  if (values.subject !== seen.subject) change.subject = values.subject;
  if (values.body !== seen.body) change.body = values.body;
  return Object.keys(change).length === 0 ? null : change;
}
