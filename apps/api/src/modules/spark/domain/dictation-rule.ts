import type { SparkDictation } from "@orderpilot/shared";
import { declaredOrigin } from "./spark-origin.js";

/**
 * Whether the web app may offer the browser's own speech service for
 * dictation. That service hears the person's voice outside the AI gateway's
 * destination check, so it is offered only when the deployment declares its
 * data synthetic. It reuses the gateway's fail-closed reading of the setting:
 * anything unreadable is real, and real means no. This is advice to the web
 * app and not a control, because a browser could ignore it.
 */
export function dictationRuleOf(read: () => unknown): SparkDictation {
  return { browserService: declaredOrigin(read) === "synthetic" };
}
