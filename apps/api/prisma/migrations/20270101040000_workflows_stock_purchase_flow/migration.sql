-- The SPR's own flow, `stock-purchase`, beside the sales order's (#251, point 1). Data only:
-- one row, and no table, column or enum changes.
--
-- A release runs the migrations and not the seed (ADR 0086, decision 7). Without this row the
-- first SPR submitted on a server that is not seeded would be refused for want of a definition.
-- The seed adds the same row under the same id, because the seeded SPRs point at it, so either
-- may come first and the other then changes nothing. The values are SPR_FLOW's, in
-- apps/api/src/modules/workflows/domain/spr-flow.ts, and a test holds the two together.
INSERT INTO "WorkflowDefinition" ("id", "key", "version", "name", "description", "config", "active", "updatedAt")
VALUES (
  '00000000-0000-4000-8000-0000000927c2',
  'stock-purchase',
  1,
  'Stock purchase',
  'An SPR from its submission to its vendor PO. No order waits on it.',
  '{
    "steps": [
      { "key": "submitted", "label": "SPR submitted", "ownerRole": "PRODUCT_MANAGER", "optional": false },
      { "key": "routed", "label": "Sent to the approvers", "ownerRole": "SUPPORT", "optional": false },
      { "key": "decided", "label": "SPR decided", "ownerRole": "APPROVER", "optional": false },
      { "key": "handed-back", "label": "Handed back", "ownerRole": "SUPPORT", "optional": false },
      { "key": "vendor-po-placed", "label": "Vendor PO placed", "ownerRole": "PRODUCT_MANAGER", "optional": false }
    ]
  }'::jsonb,
  true,
  CURRENT_TIMESTAMP
)
ON CONFLICT DO NOTHING;
