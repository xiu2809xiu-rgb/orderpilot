import { hasPermission, useSessionStore } from "@/stores/session";

/** Where the upload and review page lives. */
export const UPLOAD_PATH = "/upload";

/**
 * Upload runs on demo documents until its own story connects it (P-18). Like
 * the component gallery, it shows in a demo session and in development, and a
 * real deployment does not have it. Spark is not a demo part any more: it
 * asks the API, and `useSparkEntry` says who has it.
 */
export function useDemoParts(): boolean {
  const demo = useSessionStore((state) => state.session?.demo ?? false);
  return import.meta.env.DEV || demo;
}

/**
 * Whether this session is shown Spark, in every deployment: whoever holds
 * `spark.use`. The API decides again on each call, so hiding the button is
 * only the courtesy and never the control.
 */
export function useSparkEntry(): boolean {
  const session = useSessionStore((state) => state.session);
  return hasPermission(session, "spark.use");
}

/** Whether this session is shown a way to the upload page: only a role that may upload. */
export function useUploadEntry(): boolean {
  const session = useSessionStore((state) => state.session);
  return useDemoParts() && hasPermission(session, "documents.upload");
}
