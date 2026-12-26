import {
  ATTACHMENT_REFUSAL_PATH,
  orderAttachRefusalSchema,
  type OrderAttachRefusal,
  type OrderAttachment,
} from "@orderpilot/shared";
import { ApiError } from "@/lib/api/errors";
import { documentPath } from "./seededOrderValues";

/** One attached file as a row says it, before any word is chosen. */
export interface AttachmentFacts {
  readonly id: string;
  /** The uploader's own file name, or null for anyone else. */
  readonly fileName: string | null;
  /** Where the uploader opens it, or null for anyone else and where the Upload page is closed. */
  readonly href: string | null;
  readonly state: OrderAttachment["state"];
  readonly attachedAt: string;
}

/**
 * The server hands a file's name and id to its uploader only, so a row built
 * from them is a link for the uploader and a plain sentence for everyone else.
 * The Upload page is a demo part: where it is not open the name stays plain.
 */
export function attachmentFacts(
  list: readonly OrderAttachment[],
  canOpen: boolean,
): readonly AttachmentFacts[] {
  return list.map((item) => ({
    id: item.id,
    fileName: item.mine ? item.fileName : null,
    href:
      item.mine && item.documentId !== null && canOpen
        ? documentPath(item.documentId)
        : null,
    state: item.state,
    attachedAt: item.attachedAt,
  }));
}

/** The code of a refused attach, from the error's details (path `attachment`), or null for any other failure. */
export function attachRefusalOf(error: unknown): OrderAttachRefusal | null {
  if (!(error instanceof ApiError)) return null;
  const first = error.details.find(
    (detail) => detail.path === ATTACHMENT_REFUSAL_PATH,
  );
  const parsed = orderAttachRefusalSchema.safeParse(first?.message);
  return parsed.success ? parsed.data : null;
}
