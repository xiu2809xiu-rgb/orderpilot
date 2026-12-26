import { Inject, Injectable } from "@nestjs/common";
import {
  issueApprovedWrite,
  type ApprovedWrite,
} from "./domain/approved-write.js";
import {
  claimRefusal,
  type RefusalReason,
} from "./domain/write-approval-rules.js";
import type { WriteCommand } from "./domain/write-command.js";
import { previewHashOf } from "./domain/write-preview.js";
import { WriteApprovalRepository } from "./write-approval.repository.js";

export type Claim =
  | { readonly kind: "granted"; readonly grant: ApprovedWrite }
  | { readonly kind: "refused"; readonly reason: RefusalReason };

/**
 * The only issuer of an `ApprovedWrite`. It spends an approval in one
 * conditional update and, when that wins, hands out the capability the adapter
 * asks for. When it loses it reads the row to say why.
 */
@Injectable()
export class ApprovalGate {
  constructor(
    @Inject(WriteApprovalRepository)
    private readonly approvals: WriteApprovalRepository,
  ) {}

  async claim(
    approvalId: string,
    connectorId: string,
    command: WriteCommand,
    now: Date,
  ): Promise<Claim> {
    const hash = previewHashOf(connectorId, command);
    if (await this.approvals.claim(approvalId, connectorId, hash, now)) {
      return {
        kind: "granted",
        grant: issueApprovedWrite({
          approvalId,
          connectorId,
          previewHash: hash,
          command,
        }),
      };
    }
    const row = await this.approvals.findById(approvalId);
    // A claim that lost to another caller a moment ago finds the row already used.
    const reason = claimRefusal(row, hash, now, connectorId) ?? "already-used";
    return { kind: "refused", reason };
  }
}
