import {
  IDEMPOTENCY_KEY_HEADER,
  ROLES,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { expect } from "vitest";
import { PasswordHasher } from "../../src/auth/domain/password-hasher.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import { sprSubmittedFact } from "../../src/modules/workflows/domain/spr-handoff.contract.js";
import {
  SprHandoff,
  type SprSubmitted,
} from "../../src/modules/workflows/domain/spr-handoff.js";
import { StockSprRepository } from "../../src/modules/workflows/stock-spr.repository.js";
import { WorkflowsModule } from "../../src/modules/workflows/workflows.module.js";
import { UserRepository } from "../../src/users/user.repository.js";
import { API, call, demoSignIn, passwordSignIn, type Browser } from "./auth.js";
import { TEST_DEMO_PASSWORD } from "./infrastructure.js";
import { resetTestData } from "./reset.js";
import { createTestApp, type TestApp } from "./test-app.js";

/** A second person in a role, so that "only this one" can be told from "only this role". */
export const SECOND = {
  OTHER_APPROVER: { name: "Second Approver", role: "APPROVER" },
  OTHER_PM: { name: "Second Product Manager", role: "PRODUCT_MANAGER" },
} as const;
export type Who = Role | keyof typeof SECOND;
export type Step =
  "route" | "approve" | "reject" | "undo" | "hand-back" | "withdraw";

const BODIES: Partial<Record<Step, object>> = {
  approve: { comment: "Checked against the quote." },
  reject: { comment: "Cover is enough." },
  withdraw: { reason: "The customer called it off." },
};

/**
 * An app with an SPR's own flow to walk over HTTP, on area 4's real policy
 * (#251, point 1): a session for every role and a second approver and product
 * manager. An SPR gets in through the port, as it will from the form (P-60).
 */
export class SprFlowHarness {
  private readonly sessions = new Map<Who, Browser>();
  private serial = 0;

  private constructor(
    readonly t: TestApp,
    /** The first number this harness gives out, so that two never share one. */
    private readonly from: number,
  ) {}

  static async start(
    limits: "on" | "off",
    override?: Parameters<typeof createTestApp>[2],
    from = 8000,
  ): Promise<SprFlowHarness> {
    await resetTestData();
    const env = { APPROVER_GROUP: "on", APPROVAL_LIMITS: limits };
    const h = new SprFlowHarness(await createTestApp(env, [], override), from);
    for (const role of ROLES) h.sessions.set(role, await demoSignIn(h.t, role));
    for (const who of ["OTHER_APPROVER", "OTHER_PM"] as const) {
      const email = `${who.toLowerCase().replace("_", ".")}@example.test`;
      await h.t.app.get(UserRepository).create({
        email,
        displayName: SECOND[who].name,
        role: SECOND[who].role,
        passwordHash: await h.t.app
          .get(PasswordHasher)
          .hash(TEST_DEMO_PASSWORD),
      });
      h.sessions.set(who, await passwordSignIn(h.t, email));
    }
    return h;
  }

  get database(): Database {
    return this.t.app.get(Database);
  }
  /** The flow's own. `OrderStatusModule` has a second one, for its reader. */
  get sprs(): StockSprRepository {
    return this.t.app
      .select(WorkflowsModule)
      .get(StockSprRepository, { strict: true });
  }

  as(who: Who): Browser {
    const browser = this.sessions.get(who);
    if (!browser) throw new Error(`No session for ${who}`);
    return browser;
  }
  personOf(who: Who) {
    const { id, displayName } = this.as(who).session.user;
    return { userId: id, name: displayName };
  }

  send(
    who: Who | null,
    recordNo: string,
    step: Step,
    { body = BODIES[step], key }: { body?: object; key?: string } = {},
  ) {
    const url = `${API}/workflows/sprs/${recordNo}/${step}`;
    return call(this.t, who && this.as(who), "post", url, {
      csrf: true,
      ...(body ? { body } : {}),
    }).set(key ? { [IDEMPOTENCY_KEY_HEADER]: key } : {});
  }
  /** The same, for a step that has to work before the one under test. */
  async taken(who: Who, recordNo: string, step: Step) {
    const res = await this.send(who, recordNo, step);
    expect(res.status, `${who} ${step}: ${JSON.stringify(res.body)}`).toBe(200);
    return res;
  }

  /** Submits an SPR, new unless it is given a number, and answers its number. */
  async submitted(changes: Partial<SprSubmitted> = {}): Promise<string> {
    this.serial += 1;
    const no =
      changes.recordNo ?? `SPR-20270104-${String(this.from + this.serial)}`;
    const raiser = {
      ...this.personOf("PRODUCT_MANAGER"),
      role: "PRODUCT_MANAGER",
    } as const;
    await this.database.transaction(() =>
      this.t.app
        .get(SprHandoff, { strict: false })
        .submitted(sprSubmittedFact(no, raiser, changes)),
    );
    return no;
  }
  async routed(changes: Partial<SprSubmitted> = {}): Promise<string> {
    const no = await this.submitted(changes);
    await this.taken("SUPPORT", no, "route");
    return no;
  }
  async decided(step: "approve" | "reject"): Promise<string> {
    const no = await this.routed();
    await this.taken("APPROVER", no, step);
    return no;
  }

  async read(no: string) {
    const stored = await this.sprs.find(no);
    if (!stored) throw new Error(`${no} is not stored`);
    return stored;
  }

  /** Gives a role a permission for the length of one check. */
  async holding(
    role: Role,
    permission: Permission,
    check: () => Promise<void>,
  ): Promise<void> {
    const matrix = this.t.app.get(RolePermissionRepository, { strict: false });
    await matrix.grant(role, permission);
    try {
      await check();
    } finally {
      await matrix.revoke(role, permission);
    }
  }
}
