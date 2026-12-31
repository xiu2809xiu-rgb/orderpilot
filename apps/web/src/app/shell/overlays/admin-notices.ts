import { deferredModule } from "@/lib/deferred";
import { deferredPart } from "./deferred";

// What the bell tells the approvers. Only their bell holds it, and only while
// it is open, so it stays out of everybody's first load.
export const adminNoticesModule = deferredModule(
  () => import("@/features/governance/notices/AdminNotices"),
);

export const AdminNotices = deferredPart(
  adminNoticesModule,
  (loaded) => loaded.AdminNotices,
);
