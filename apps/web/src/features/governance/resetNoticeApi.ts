import { twoStepRoutes, type TwoStepStatus } from "@orderpilot/shared";
import { apiClient } from "@/lib/api/instance";

/**
 * Marks the person's notice of a two-step reset seen, with any older one, and
 * answers with the card's fresh state. By hand with apiClient.call, as the
 * other two-step calls are (src/lib/api/two-step.ts).
 */
export async function markResetNoticeSeen(id: string): Promise<TwoStepStatus> {
  return (await apiClient.call(twoStepRoutes.resetNoticeSeen, { id })).data;
}
