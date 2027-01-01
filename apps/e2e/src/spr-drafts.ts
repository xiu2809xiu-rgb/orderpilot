import { randomUUID } from "node:crypto";
import {
  IDEMPOTENCY_KEY_HEADER,
  itemListSchema,
  sprDraftResponseSchema,
  vendorListSchema,
  type CreateSprBody,
  type SprDraftDetail,
} from "@orderpilot/shared";
import { callAs } from "./api.js";

const firstOf = (list: string) =>
  callAs("PRODUCT_MANAGER", "GET", `/master-data/${list}?pageSize=1`);

/** Writes a draft as the product manager and gives what the server now holds. */
async function write(
  route: string,
  body: unknown,
  expected: number,
): Promise<SprDraftDetail> {
  const answer = await callAs(
    "PRODUCT_MANAGER",
    "POST",
    route,
    body,
    undefined,
    { [IDEMPOTENCY_KEY_HEADER]: randomUUID() },
  );
  if (answer.status !== expected)
    throw new Error(
      `POST ${route} answered ${String(answer.status)}: ${JSON.stringify(answer.body)}`,
    );
  return sprDraftResponseSchema.parse(answer.body).data;
}

/**
 * The product manager starts the draft of an SPR through the API, because no
 * page writes one yet (#156). It is for the first item and the first vendor
 * there are, unless `asked` names another.
 */
export async function storeSprDraft(
  asked: Partial<CreateSprBody> = {},
): Promise<SprDraftDetail> {
  const [item] = itemListSchema.parse((await firstOf("items")).body).data;
  const [vendor] = vendorListSchema.parse((await firstOf("vendors")).body).data;
  return write(
    "/sprs",
    {
      itemNo: item?.no,
      vendorNo: vendor?.no,
      quantity: "5",
      reason: "",
      needBy: null,
      ...asked,
    },
    201,
  );
}

/** The product manager gives a draft up. */
export const voidSprDraft = ({
  recordNo,
  version,
}: SprDraftDetail): Promise<SprDraftDetail> =>
  write(
    `/sprs/${recordNo}/void`,
    { version, reason: "Started by a test" },
    200,
  );
