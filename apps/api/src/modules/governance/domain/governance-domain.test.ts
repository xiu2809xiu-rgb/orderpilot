import {
  CLASSIFICATIONS,
  AI_PROVIDERS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLES,
  type AiDestinationRule,
  type Classification,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../../common/domain-error.js";
import { OrderMasking } from "../../orders/domain/order-masking.js";
import { decideAiDestination } from "./ai-destination-policy.js";
import {
  SAMPLE_RULES,
  mask,
  maskAmount,
  maskCost,
  sampleNoteRule,
} from "./masking.js";
import {
  MatrixRuleRefusedError,
  assertCanGrant,
  assertCanRevoke,
  lockRepairs,
  pairsToSeed,
  planCopy,
} from "./matrix-rules.js";

/** The refusal a rule threw, so a test can read which rule it names. */
function refusalOf(attempt: () => unknown): unknown {
  try {
    attempt();
  } catch (error) {
    return error instanceof MatrixRuleRefusedError ? error.refusal : error;
  }
  return null;
}

describe("matrix rules", () => {
  it("never lets the system admin raise or route an SPR, take in a document or confirm what was read from one (#383, P-18 step 6, #155)", () => {
    for (const permission of [
      "spr.raise",
      "spr.route",
      "documents.upload",
      "documents.review",
      "documents.delete",
    ] as const) {
      expect(
        refusalOf(() => {
          assertCanGrant("SYSTEM_ADMIN", permission);
        }),
      ).toEqual({ rule: "locked-cell", permission, lock: "never" });
      expect(() => {
        assertCanGrant("SUPPORT", permission);
      }).not.toThrow();
    }
  });

  it("keeps approvals.decide on for the approver role, so no one can silence the approvers (#383)", () => {
    expect(
      refusalOf(() => {
        assertCanRevoke("APPROVER", "approvals.decide");
      }),
    ).toEqual({
      rule: "locked-cell",
      permission: "approvals.decide",
      lock: "always",
    });
    expect(() => {
      assertCanRevoke("MANAGEMENT", "approvals.decide");
    }).not.toThrow();
    // A copy onto the approver role from one without it would take it away.
    expect(
      refusalOf(() =>
        planCopy("FINANCE", "APPROVER", ["orders.read"], ["approvals.decide"]),
      ),
    ).toMatchObject({ rule: "locked-cell", lock: "always" });
  });

  it("says which locked cells the table breaks, so the seed can repair them (#383)", () => {
    expect(
      lockRepairs([
        { role: "SYSTEM_ADMIN", permission: "documents.upload" },
        { role: "SYSTEM_ADMIN", permission: "users.read" },
        { role: "SUPPORT", permission: "spr.route" },
      ]),
    ).toEqual({
      remove: [{ role: "SYSTEM_ADMIN", permission: "documents.upload" }],
      restore: [
        { role: "SYSTEM_ADMIN", permission: "roles.manage" },
        { role: "APPROVER", permission: "approvals.decide" },
      ],
    });
    expect(
      lockRepairs([
        { role: "SYSTEM_ADMIN", permission: "roles.manage" },
        { role: "APPROVER", permission: "approvals.decide" },
      ]),
    ).toEqual({ remove: [], restore: [] });
  });

  it("names the rule that refused, for the audit row (#378)", () => {
    expect(
      refusalOf(() => {
        assertCanGrant("SYSTEM_ADMIN", "payments.post");
      }),
    ).toEqual({
      rule: "locked-cell",
      permission: "payments.post",
      lock: "never",
    });
    expect(
      refusalOf(() => {
        assertCanRevoke("SYSTEM_ADMIN", "roles.manage");
      }),
    ).toEqual({
      rule: "locked-cell",
      permission: "roles.manage",
      lock: "always",
    });
    expect(refusalOf(() => planCopy("FINANCE", "FINANCE", [], []))).toEqual({
      rule: "same-role",
    });
    expect(
      refusalOf(() =>
        planCopy(
          "FINANCE",
          "SYSTEM_ADMIN",
          ["payments.post"],
          ["roles.manage"],
        ),
      ),
    ).toMatchObject({ rule: "locked-cell", lock: "never" });
  });

  it("refuses to grant the system admin a right to approve, post or pay", () => {
    for (const permission of [
      "approvals.decide",
      "payments.confirm",
      "payments.post",
    ] as const) {
      expect(() => {
        assertCanGrant("SYSTEM_ADMIN", permission);
      }).toThrow(DomainError);
      expect(() => {
        assertCanGrant("FINANCE", permission);
      }).not.toThrow();
    }
  });

  it("refuses to revoke the right to edit the matrix from the system admin", () => {
    expect(() => {
      assertCanRevoke("SYSTEM_ADMIN", "roles.manage");
    }).toThrow(DomainError);
    expect(() => {
      assertCanRevoke("SUPPORT", "roles.manage");
    }).not.toThrow();
  });

  it("plans a copy as what to grant and what to revoke", () => {
    const plan = planCopy(
      "SUPPORT",
      "WAREHOUSE",
      ["orders.read", "documents.upload"],
      ["orders.read", "documents.read"],
    );
    expect(plan).toEqual({
      grant: ["documents.upload"],
      revoke: ["documents.read"],
    });
  });

  it("refuses a copy onto the same role, or one that breaks a locked cell", () => {
    expect(() => planCopy("FINANCE", "FINANCE", [], [])).toThrow(DomainError);
    expect(() =>
      planCopy("FINANCE", "SYSTEM_ADMIN", ["payments.post"], ["roles.manage"]),
    ).toThrow(DomainError);
  });
});

describe("masking", () => {
  const field = "sample.customerNote";

  it("returns the value only to a role the rule lists", () => {
    const shown = mask(SAMPLE_RULES, "SUPPORT", field, "a note");
    expect(shown).toMatchObject({ masked: false, value: "a note" });
  });

  it("returns null and the reason to every other role", () => {
    const hiddenFrom = ROLES.filter(
      (role) => !SAMPLE_RULES[0]?.visibleTo.includes(role),
    );
    expect(hiddenFrom.length).toBeGreaterThan(0);
    for (const role of hiddenFrom) {
      const hidden = mask(SAMPLE_RULES, role, field, "a note");
      expect(hidden).toMatchObject({
        masked: true,
        value: null,
        reason: "role",
      });
      expect(JSON.stringify(hidden)).not.toContain("a note");
    }
  });

  it("shows a field that has no rule", () => {
    expect(mask(SAMPLE_RULES, "WAREHOUSE", "other", "x").masked).toBe(false);
  });
});

describe("an amount built from the selling price (#275)", () => {
  const priceRule = SAMPLE_RULES.find(
    (rule) => rule.field === "item.unitPrice",
  );

  it("hides it from Warehouse and Logistics with the price reason, and never sends the figure", () => {
    for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
      const hidden = maskAmount(role, "8600.36");
      expect(hidden, role).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
      expect(JSON.stringify(hidden), role).not.toContain("8600.36");
    }
  });

  it("shows it to exactly the roles the selling price's rule lists", () => {
    expect(priceRule).toBeDefined();
    for (const role of ROLES) {
      const sees = priceRule?.visibleTo.includes(role) ?? false;
      expect(maskAmount(role, "1.00").masked, role).toBe(!sees);
    }
  });

  it("answers every role exactly as the Orders page does, so no page shows what another hides", () => {
    const orders = new OrderMasking();
    for (const role of ROLES) {
      expect(maskAmount(role, "8600.36"), role).toEqual(
        orders.amount(role, "8600.36"),
      );
    }
  });

  it("a missing role sees no amount", () => {
    for (const role of [null, undefined]) {
      expect(maskAmount(role, "8600.36")).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
    }
  });
});

describe("an amount built from the item cost (#382)", () => {
  it("shows it to exactly the four roles the item cost's rule lists", () => {
    // Pinned, not read from the rule: who sees an SPR's cost is a decision,
    // and a change to it must be made here too, on purpose.
    expect(ROLES.filter((role) => !maskCost(role, "1.00").masked)).toEqual([
      "PRODUCT_MANAGER",
      "APPROVER",
      "FINANCE",
      "MANAGEMENT",
    ]);
  });

  it("hides it from Support and the Auditor, who see selling prices, with the price reason and no figure", () => {
    for (const role of [
      "SUPPORT",
      "AUDITOR",
      "WAREHOUSE",
      "LOGISTICS",
      "SYSTEM_ADMIN",
    ] as const) {
      const hidden = maskCost(role, "1618.96");
      expect(hidden, role).toMatchObject({
        field: "item.unitCost",
        masked: true,
        value: null,
        reason: "price",
      });
      expect(JSON.stringify(hidden), role).not.toContain("1618.96");
    }
    // Not the selling price's rule: those two see an order's amount.
    expect(maskAmount("SUPPORT", "1618.96").masked).toBe(false);
    expect(maskAmount("AUDITOR", "1618.96").masked).toBe(false);
  });

  it("answers every role exactly as the Items page masks an item's cost", () => {
    for (const role of ROLES) {
      expect(maskCost(role, "16.52"), role).toEqual(
        mask(SAMPLE_RULES, role, "item.unitCost", "16.52"),
      );
    }
  });

  it("a missing role sees no cost", () => {
    for (const role of [null, undefined]) {
      expect(maskCost(role, "1618.96")).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
    }
  });
});

describe("the sample note's rule, read from the matrix (F-8)", () => {
  it("shows the note by default to the five roles the sample rule named", () => {
    const holders = ROLES.filter((role) =>
      (DEFAULT_ROLE_PERMISSIONS[role] as readonly string[]).includes(
        "masking.customerNote",
      ),
    );
    expect(holders).toEqual([
      "PRODUCT_MANAGER",
      "APPROVER",
      "SUPPORT",
      "MANAGEMENT",
      "AUDITOR",
    ]);
  });

  it("builds the rule from the roles the matrix gives it", () => {
    const rule = sampleNoteRule(["WAREHOUSE"]);
    expect(rule).toMatchObject({
      field: "sample.customerNote",
      classification: "internal",
      reason: "role",
      visibleTo: ["WAREHOUSE"],
    });
    expect(mask([rule], "WAREHOUSE", rule.field, "a note")).toMatchObject({
      masked: false,
      value: "a note",
    });
    expect(mask([rule], "SUPPORT", rule.field, "a note")).toMatchObject({
      masked: true,
      value: null,
      reason: "role",
    });
  });

  it("lists the roles in the matrix's order, however they arrive", () => {
    expect(
      sampleNoteRule(["AUDITOR", "SUPPORT", "APPROVER"]).visibleTo,
    ).toEqual(["APPROVER", "SUPPORT", "AUDITOR"]);
  });

  it("hides the note from everyone when the matrix shows it to nobody", () => {
    const rule = sampleNoteRule([]);
    for (const role of ROLES) {
      expect(mask([rule], role, rule.field, "a note").masked, role).toBe(true);
    }
  });
});

describe("which default pairs the seed adds (F-8)", () => {
  const defaults = {
    SUPPORT: ["orders.read", "orders.create"],
    WAREHOUSE: ["orders.read"],
  } as const;

  it("adds every default pair nobody revoked on purpose", () => {
    expect(pairsToSeed(defaults, [])).toEqual([
      { role: "SUPPORT", permission: "orders.read" },
      { role: "SUPPORT", permission: "orders.create" },
      { role: "WAREHOUSE", permission: "orders.read" },
    ]);
  });

  it("leaves out a pair revoked on purpose, and only that pair", () => {
    expect(
      pairsToSeed(defaults, [{ role: "SUPPORT", permission: "orders.read" }]),
    ).toEqual([
      { role: "SUPPORT", permission: "orders.create" },
      { role: "WAREHOUSE", permission: "orders.read" },
    ]);
  });

  it("is not changed by a revoked pair that is not a default", () => {
    expect(
      pairsToSeed(defaults, [{ role: "WAREHOUSE", permission: "users.read" }]),
    ).toHaveLength(3);
  });
});

describe("data sent to AI providers", () => {
  it("allows synthetic data of any classification to every provider", () => {
    for (const provider of AI_PROVIDERS) {
      for (const classification of CLASSIFICATIONS) {
        expect(
          decideAiDestination({ provider, classification, origin: "synthetic" })
            .allowed,
        ).toBe(true);
      }
    }
  });

  it("refuses real data to every provider by default", () => {
    for (const provider of AI_PROVIDERS) {
      const decision = decideAiDestination({
        provider,
        classification: "public",
        origin: "real",
      });
      expect(decision).toMatchObject({
        allowed: false,
        rule: "synthetic-data-only",
      });
    }
  });

  it("keeps real restricted data from every provider, whatever its rule is widened to (#633)", () => {
    for (const provider of AI_PROVIDERS) {
      const widened: AiDestinationRule[] = [
        {
          provider,
          origins: ["synthetic", "real"],
          classifications: [...CLASSIFICATIONS],
        },
      ];
      const decisionOn = (classification: Classification) =>
        decideAiDestination(
          { provider, classification, origin: "real" },
          widened,
        );
      expect(decisionOn("restricted")).toMatchObject({
        allowed: false,
        rule: "real-restricted-data",
      });
      // The rule does open the rest, so it is not the default that refused.
      expect(decisionOn("confidential").allowed).toBe(true);
    }
  });

  it("refuses a provider that has no rule, and a classification a rule leaves out", () => {
    expect(
      decideAiDestination(
        { provider: "mock", classification: "internal", origin: "synthetic" },
        [],
      ).rule,
    ).toBe("no-rule-for-provider");
    expect(
      decideAiDestination(
        {
          provider: "mock",
          classification: "restricted",
          origin: "synthetic",
        },
        [
          {
            provider: "mock",
            origins: ["synthetic"],
            classifications: ["public"],
          },
        ],
      ).rule,
    ).toBe("classification-not-allowed");
  });
});
