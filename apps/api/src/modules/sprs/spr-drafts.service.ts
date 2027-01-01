import { Inject, Injectable } from "@nestjs/common";
import {
  sprNumberSchema,
  type CreateSprBody,
  type FieldIssue,
  type PatchSprBody,
  type SprDraftDetail,
  type VoidSprBody,
} from "@orderpilot/shared";
import { z } from "zod";
import { AuditService } from "../../audit/audit.service.js";
import type { AuthUser } from "../../auth/auth-context.js";
import { Clock } from "../../common/clock.js";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
} from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import {
  ItemToBuyLookup,
  type ItemToBuy,
} from "../master-data/item-to-buy-lookup.js";
import { VendorLookup } from "../master-data/vendor-lookup.js";
import {
  CommandReplayService,
  type KeepAnswer,
} from "../workflows/command-replay.service.js";
import { unitCostOf } from "./domain/spr-cost.js";
import type { SprDraft, StockAtSave } from "./domain/spr-draft.js";
import { SprNumberAllocator } from "./spr-number.allocator.js";
import { SprRepository } from "./spr.repository.js";
import { SprsService } from "./sprs.service.js";

/** Who writes, and where the request came from, so its audit event leads back to both. */
export interface SprWriter {
  readonly user: AuthUser;
  readonly ip: string | null;
  readonly traceId: string;
}

/** What is kept of a first save for a second press: the number alone, so that no cost is kept with it. */
const savedSchema = z.object({ recordNo: sprNumberSchema });
type Saved = z.infer<typeof savedSchema>;

const STALE = "This SPR was changed by someone else. Reload it to see it.";

const stockOf = (item: ItemToBuy): StockAtSave => ({
  inventory: item.inventory,
  qtyOnSalesOrder: item.qtyOnSalesOrder,
  qtyOnPurchOrder: item.qtyOnPurchOrder,
  sold3m: item.cover.sold3m,
  cover: item.cover.state,
  readAt: item.readAt,
});

/**
 * Starts, changes and voids the draft of an SPR (ADR 0140). A person's click is
 * the only trigger, and a draft goes to nobody. The route's permission guard has
 * decided who may call, and audits its own refusals.
 *
 * Every save reads the item's stock again and keeps it with the draft. Master
 * data is asked before the transaction, never inside it.
 */
@Injectable()
export class SprDraftsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(SprRepository) private readonly repository: SprRepository,
    @Inject(SprNumberAllocator) private readonly numbers: SprNumberAllocator,
    @Inject(CommandReplayService)
    private readonly replay: CommandReplayService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ItemToBuyLookup) private readonly items: ItemToBuyLookup,
    @Inject(VendorLookup) private readonly vendors: VendorLookup,
    @Inject(SprsService) private readonly sprs: SprsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /**
   * Two SPRs for one item can both be right, so nothing in them tells a second
   * press from a second SPR. The key does: with the same one, the second press
   * gets the draft of the first.
   */
  async create(
    body: CreateSprBody,
    by: SprWriter,
    key: string,
  ): Promise<SprDraftDetail> {
    const { recordNo } = await this.replay.once(
      {
        key,
        actorUserId: by.user.id,
        command: "spr.create",
        target: "draft",
        body,
      },
      savedSchema,
      (keep) => this.createOnce(body, by, keep),
    );
    return this.sprs.one(recordNo, by.user.role);
  }

  private async createOnce(
    body: CreateSprBody,
    by: SprWriter,
    keep: KeepAnswer<Saved>,
  ): Promise<Saved> {
    const item = await this.requireItemAndVendor(body.itemNo, body.vendorNo);
    const unitCost = unitCostOf({
      sent: body.unitCost,
      kept: undefined,
      onCard: item.unitCost,
      role: by.user.role,
    });
    return this.database.transaction(async () => {
      const recordNo = await this.numbers.next(this.clock.now());
      await this.repository.insert({
        ...body,
        recordNo,
        unitCost,
        stock: stockOf(item),
        createdBy: by.user.id,
      });
      await keep({ recordNo });
      await this.record(by, recordNo, "spr.created", "started", {
        itemNo: body.itemNo,
        vendorNo: body.vendorNo,
      });
      return { recordNo };
    });
  }

  async update(
    recordNo: string,
    { version, ...sent }: PatchSprBody,
    by: SprWriter,
  ): Promise<SprDraftDetail> {
    const draft = await this.requireDraft(recordNo, version);
    const item = await this.requireItemAndVendor(
      sent.itemNo ?? draft.stored.itemNo,
      sent.vendorNo ?? draft.stored.vendorNo,
    );
    const ask = draft.edit(sent, item.unitCost, by.user.role);
    const saved = await this.database.transaction(async () => {
      if (
        !(await this.repository.update(recordNo, version, ask, stockOf(item)))
      )
        return false;
      await this.record(by, recordNo, "spr.updated", "changed", {
        fields: draft.changesIn(ask),
        version: { from: version, to: version + 1 },
      });
      return true;
    });
    if (!saved) throw await this.whyRefused(recordNo);
    return this.sprs.one(recordNo, by.user.role);
  }

  async voidDraft(
    recordNo: string,
    { version, reason }: VoidSprBody,
    by: SprWriter,
  ): Promise<SprDraftDetail> {
    await this.requireDraft(recordNo, version);
    const done = await this.database.transaction(async () => {
      if (!(await this.repository.markVoid(recordNo, version))) return false;
      await this.record(by, recordNo, "spr.voided", "voided", {
        reason,
        version: { from: version, to: version + 1 },
      });
      return true;
    });
    if (!done) throw await this.whyRefused(recordNo);
    return this.sprs.one(recordNo, by.user.role);
  }

  /** The draft as the caller read it. That it is void comes first: nobody "changed" that one. */
  private async requireDraft(
    recordNo: string,
    version: number,
  ): Promise<SprDraft> {
    const draft = await this.repository.findByNo(recordNo);
    // A sample is not stored, so its number is as unknown here as any other.
    if (!draft) throw new NotFoundError("SPR");
    draft.requireDraft();
    if (draft.stored.version !== version) throw new ConflictError(STALE);
    return draft;
  }

  /** The guarded write said no: somebody voided the draft in that moment, or saved it first. */
  private async whyRefused(recordNo: string): Promise<ConflictError> {
    const now = await this.repository.findByNo(recordNo);
    try {
      now?.requireDraft();
    } catch (error) {
      if (error instanceof ConflictError) return error;
      throw error;
    }
    return new ConflictError(STALE);
  }

  /**
   * Both by their Business Central number, and both with a name: whoever
   * decides an SPR reads the names, and area 2 takes none without.
   */
  private async requireItemAndVendor(
    itemNo: string,
    vendorNo: string,
  ): Promise<ItemToBuy> {
    const [item, vendor] = await Promise.all([
      this.items.find(itemNo),
      this.vendors.find(vendorNo),
    ]);
    const issues: FieldIssue[] = [];
    if (!item?.description.trim())
      issues.push({
        path: "itemNo",
        message: item
          ? "This item has no description in Business Central."
          : "No item has this Business Central number.",
      });
    if (!vendor?.name.trim())
      issues.push({
        path: "vendorNo",
        message: vendor
          ? "This vendor has no name in Business Central."
          : "No vendor has this Business Central number.",
      });
    if (!item || issues.length > 0) throw new ValidationFailedError(issues);
    return item;
  }

  /** An audit event never holds a cost or an amount: the trail is read by roles that may not see one. */
  private async record(
    { user, ip, traceId }: SprWriter,
    recordNo: string,
    action: string,
    did: string,
    changes: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: user.id, role: user.role },
      action,
      entityType: "Spr",
      entityId: recordNo,
      summary: `${user.displayName} ${did} draft SPR ${recordNo}`,
      changes,
      ip,
      traceId,
    });
  }
}
