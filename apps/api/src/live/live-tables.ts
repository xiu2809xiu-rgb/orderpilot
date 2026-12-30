import type { LiveList } from "@orderpilot/shared";
import type { TableName } from "../database/prisma.service.js";

/**
 * Which lists an open page asks for again once a table has changed: the ones
 * whose routes read it. A new table does not compile until somebody decides,
 * and every HTTP test checks the rest: it fails when a live route reads a
 * table that is not named for it here (`test/support/live-reads.ts`).
 *
 * None is for a table that no live route reads, or that never changes without
 * another one that is named.
 */
export const LISTS_OF_TABLE: Readonly<Record<TableName, readonly LiveList[]>> =
  {
    // Orders. Master data shows what the open orders hold of an item.
    SalesOrder: ["orders", "workflows", "master-data"],
    SalesOrderLine: ["orders", "workflows", "master-data"],
    SalesOrderAttachment: ["orders"],
    SalesOrderPoVersion: ["orders"],
    SalesOrderPoVersionLine: ["orders"],

    // Workflows. The status of an order comes from its workflow, and so does whether it still has to ship.
    WorkflowDefinition: ["workflows", "orders", "master-data"],
    WorkflowInstance: ["workflows", "orders", "master-data"],
    WorkflowTask: ["workflows"],
    WorkflowRecord: ["workflows"],
    WorkflowNotification: ["workflows"],
    WorkflowTaskSla: ["workflows"],
    PaymentConfirmation: ["workflows"],
    ApprovalUserSetup: ["workflows"],
    DocumentTypeConfig: ["workflows"],
    // An event is stored with the instance it moved, and a command is only the memory of a repeated request.
    WorkflowEvent: [],
    WorkflowCommand: [],
    RecordCounter: [],

    // Documents. What an order shows of one is on the document's own row.
    Document: ["documents", "orders"],
    DocumentPage: ["documents"],
    DocumentExtraction: ["documents"],
    DocumentClassification: ["documents"],
    DocumentField: ["documents"],
    DocumentPayee: ["documents"],
    // No page shows the cabinet yet: P-92 step 2 brings it.
    DocumentFiling: [],
    DocumentFilingPart: [],

    // Checks. Nothing writes this table yet: area 3's checks engine will.
    CheckException: ["exceptions"],

    // Messages.
    Draft: ["drafts"],

    // People, their rights and their sign-ins.
    User: ["users"],
    TwoStepSecret: ["users"],
    RolePermission: ["governance/matrix"],
    RoleDataScope: ["governance/matrix"],
    RevokedRolePermission: [],
    RefreshToken: [],
    TwoStepChallenge: [],
    RecoveryCode: [],
    AccountNotice: [],
    ProfilePicture: ["profile-pictures"],
    UserAvailability: ["availability"],

    // Governance.
    GovernanceNotice: ["governance/notices"],
    GovernanceNoticeRead: ["governance/notices"],
    // A vendor's PI shows whether its payments are held, and how its details compare with the stored ones.
    VendorBankHold: ["governance/bank-holds", "documents"],
    VendorBankHoldVerification: ["governance/bank-holds"],
    VendorBankBaseline: ["documents"],

    // Connectors.
    Connector: ["connectors"],
    ConnectorWriteApproval: [],

    // Kept for later reading. Every change writes an audit event, so a page
    // that showed them live would never rest.
    AuditEvent: [],
    AiUsageRecord: [],
    ClickstreamEvent: [],

    // A conversation with Spark is one person's own, and its panel shows it as it is written.
    SparkConversation: [],
    SparkMessage: [],

    // The platform's own.
    OutboxEvent: [],
    EventDelivery: [],
    MigrationMarker: [],
  };

/** A change here may have ended a sign-in, or closed an account. */
const SIGN_IN_TABLES: ReadonlySet<TableName> = new Set([
  "RefreshToken",
  "User",
]);

/** A change here may have taken a list away from a role. */
const RIGHTS_TABLES: ReadonlySet<TableName> = new Set(["RolePermission"]);

/** Narrows a name that came from another process, which may be of another version. */
export function isTableName(name: string): name is TableName {
  return Object.hasOwn(LISTS_OF_TABLE, name);
}

export function listsOf(tables: Iterable<TableName>): ReadonlySet<LiveList> {
  return new Set([...tables].flatMap((table) => LISTS_OF_TABLE[table]));
}

export function mayEndSignIns(tables: Iterable<TableName>): boolean {
  return [...tables].some((table) => SIGN_IN_TABLES.has(table));
}

export function mayChangeRights(tables: Iterable<TableName>): boolean {
  return [...tables].some((table) => RIGHTS_TABLES.has(table));
}

/** Whether any open page has to hear of a change to this table. */
export function concernsPages(table: TableName): boolean {
  return (
    LISTS_OF_TABLE[table].length > 0 ||
    SIGN_IN_TABLES.has(table) ||
    RIGHTS_TABLES.has(table)
  );
}
