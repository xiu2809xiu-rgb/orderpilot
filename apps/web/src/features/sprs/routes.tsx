import { Suspense, lazy } from "react";
import type { RouteObject } from "react-router";
import { Splash } from "@/app/Splash";
import type { RecordHandle } from "@/lib/records";

// Area 2's page, where an SPR is raised and decided. It opens from the list, so
// its address is under the list's, as an order's or an item's is.
const SprApprovalPage = lazy(
  () => import("@/features/workflows/SprApprovalPage"),
);

/** The page of one SPR, a record with a tab of its own, named by its number. */
export const sprRoutes: RouteObject[] = [
  {
    path: ":recordNo",
    handle: {
      record: { kind: "spr", param: "recordNo" },
    } satisfies RecordHandle,
    element: (
      <Suspense fallback={<Splash />}>
        <SprApprovalPage />
      </Suspense>
    ),
  },
];
