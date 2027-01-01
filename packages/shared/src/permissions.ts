import { z } from "zod";
import type { Role } from "./roles.js";

/**
 * The permissions the platform checks so far. Area 4 owns the role-permission
 * matrix (which role holds which) and adds the area permissions as stories land.
 * This list is the names only: the server decides, the web app never does.
 */
export const PERMISSIONS = [
  "users.read",
  "users.manage",
  "roles.read",
  "roles.manage",
  "settings.manage",
  "audit.read",
  "aiUsage.read",
  "documents.read",
  "documents.upload",
  // P-18 step 6: confirming and correcting what the AI read from a document. Support only.
  "documents.review",
  // Deleting an upload (ADR 0090). Support only: a person erases their own upload, retention is the backstop.
  "documents.delete",
  "orders.read",
  // P-49: making an order and editing a draft. The system admin never holds them.
  "orders.create",
  "orders.edit",
  // Area 3 (D-1): the tracker and an order's timeline, the exceptions queue and the KPIs.
  "tracker.read",
  "exceptions.read",
  "insights.read",
  // Acting on money and approvals. The system admin role never holds these
  // (see governance/matrix.ts). The default matrix below grants approvals.decide
  // to the approver and to Management, which decides what is above an
  // approver's limit and what escalates while the approver is away (ADR 0041).
  // Management retires at ADR 0058 step 6, and the approver holds every read
  // it has. payments.confirm goes to finance. payments.post stays ungranted:
  // no route uses it yet, and area 4 decides it.
  "approvals.decide",
  "payments.confirm",
  "payments.post",
  // Area 2 (C-1): the workflow screens, SPR reads, and other people's approver inboxes.
  "workflows.read",
  "spr.read",
  "workflows.inboxes.any",
  // Marking a task in the caller's own inbox as done. The system admin never
  // holds it (see governance/matrix.ts).
  "tasks.complete",
  // Area 4 (F-8): who sees the masking sample's customer note. The sample rule
  // reads its roles from the matrix, so this row shows or hides the note.
  "masking.customerNote",
  // P-60 (#155): starting, changing and voiding the draft of an SPR. The
  // Product manager's alone, and the system admin never holds it. It decides
  // nothing: an approver does, and never an SPR of their own (ADR 0044).
  "spr.raise",
  // Area 4 (#252): the coordinator routes each SPR to the approver group and
  // hands it back. Support holds it, and never decides an SPR (ADR 0056).
  "spr.route",
  // P-95: asking Spark. Spark's tools are read-only and run as the person
  // asking, so this only opens the conversation: what an answer may show is
  // still decided by the permission each tool needs. The system admin does not
  // hold it by default, as it reads no orders either.
  "spark.use",
  // P-87 (ADR 0104): drafts of customer messages. Reading is for the roles that
  // may see prices, because a person's text can hold one and cannot be masked
  // field by field. Writing is Support's: it sends customer updates.
  "drafts.read",
  "drafts.edit",
  // P-87 step 2 (ADR 0104): a message leaves the system. Support's alone, and
  // a name of its own so drafting and sending can be split later. A route that
  // sends also needs drafts.read and drafts.edit, so this one alone sends nothing.
  "drafts.send",
  // P-94 (ADR 0131): an audit pack takes many papers out of the system at once,
  // also the uploads of colleagues, which a person cannot open one by one. The
  // route also needs orders.read, documents.read and workflows.read, so this one
  // alone opens nothing. Area 4 reviews who holds it (#252).
  "auditPacks.build",
] as const;

export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/**
 * The default role-permission matrix: which role holds which permission. The
 * API seeds it into the RolePermission table (P-10) and the web app's tests use
 * the same table, so the two never disagree. Area 4 owns the live matrix and
 * edits it in the database; this is only where a fresh database starts.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  SYSTEM_ADMIN: [
    "users.read",
    "users.manage",
    "roles.read",
    "roles.manage",
    "settings.manage",
    "audit.read",
    "aiUsage.read",
  ],
  PRODUCT_MANAGER: [
    "orders.read",
    "orders.create",
    "orders.edit",
    "documents.read",
    "tracker.read",
    "insights.read",
    "workflows.read",
    "spr.read",
    "spr.raise",
    "tasks.complete",
    "masking.customerNote",
    "spark.use",
  ],
  // ADR 0058 step 4: the approver takes the four reads Management has today
  // (exceptions, insights, AI usage and every inbox), so retiring Management
  // removes no power from anyone who stays.
  APPROVER: [
    "orders.read",
    "documents.read",
    "aiUsage.read",
    "tracker.read",
    "exceptions.read",
    "insights.read",
    "workflows.read",
    "spr.read",
    "approvals.decide",
    "workflows.inboxes.any",
    "tasks.complete",
    "masking.customerNote",
    "spark.use",
  ],
  SUPPORT: [
    "orders.read",
    "orders.create",
    "orders.edit",
    "documents.read",
    "documents.upload",
    "documents.review",
    "documents.delete",
    "tracker.read",
    "exceptions.read",
    "workflows.read",
    "tasks.complete",
    "masking.customerNote",
    // The coordinator: Support routes each SPR, so it reads them (#252).
    "spr.read",
    "spr.route",
    "spark.use",
    "drafts.read",
    "drafts.edit",
    "drafts.send",
    "auditPacks.build",
  ],
  WAREHOUSE: [
    "orders.read",
    "documents.read",
    "tracker.read",
    "exceptions.read",
    "workflows.read",
    "tasks.complete",
    "spark.use",
  ],
  FINANCE: [
    "orders.read",
    "documents.read",
    "tracker.read",
    "exceptions.read",
    "workflows.read",
    "payments.confirm",
    "tasks.complete",
    "spark.use",
    // Finance answers the auditors' questions about invoices and payments.
    "auditPacks.build",
  ],
  LOGISTICS: [
    "orders.read",
    "documents.read",
    "tracker.read",
    "exceptions.read",
    "workflows.read",
    "tasks.complete",
    "spark.use",
  ],
  MANAGEMENT: [
    "orders.read",
    "documents.read",
    "aiUsage.read",
    "tracker.read",
    "exceptions.read",
    "insights.read",
    "workflows.read",
    "spr.read",
    "approvals.decide",
    "workflows.inboxes.any",
    "masking.customerNote",
    "spark.use",
  ],
  AUDITOR: [
    "orders.read",
    "audit.read",
    "aiUsage.read",
    "roles.read",
    "tracker.read",
    "exceptions.read",
    "insights.read",
    "workflows.read",
    "spr.read",
    "workflows.inboxes.any",
    "masking.customerNote",
    "spark.use",
  ],
};
