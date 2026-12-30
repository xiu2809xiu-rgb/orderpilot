import { DemoBadge } from "@/components/common";

/**
 * The labels that stop made-up data being mistaken for real. Mock data, where
 * `meta.mock` is true, wears both in one pill. An order the state machine runs has a real
 * status, but it is still a synthetic order, so it keeps that label. While a
 * page waits for the answer it asks for the usual one, which then lies unseen
 * under the grey block of the page's head and gives it its size.
 */
export function MockBadges({ mock }: { mock: boolean | undefined }) {
  if (mock === undefined) return null;
  return mock ? (
    <DemoBadge kind="mock" also="synthetic" />
  ) : (
    <DemoBadge kind="synthetic" />
  );
}
