import type { Logger } from "@nestjs/common";
import { ConflictError } from "../../common/domain-error.js";

/** The row moved between the read and the compare and set: the person's version is stale. Shared by every use case that saves. */
export function raceLost(logger: Logger, id: string): never {
  logger.warn({ draftId: id }, "A draft changed while it was being saved");
  throw new ConflictError(
    "Someone changed this draft since you opened it. Reload it and try again.",
  );
}
