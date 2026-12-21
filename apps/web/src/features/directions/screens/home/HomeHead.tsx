import type { ReactNode } from "react";
import { HomeHeader } from "./HomeHeader";
import { YourNumbers } from "./YourNumbers";

/**
 * The head of Home and the role's numbers, side by side when the page has the
 * room (a container query, because the side panel opens and closes) and one
 * above the other when it has not. The numbers are not inside the `header`:
 * they are a region of their own, with their own heading. A role with no
 * counts has the head alone, across the whole width.
 */
export function HomeHead({
  title,
  actions,
}: {
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="dx-home-box">
      <div className="dx-home-head">
        <HomeHeader title={title} actions={actions} />
        <YourNumbers />
      </div>
    </div>
  );
}
