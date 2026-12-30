import { AccessCard } from "./AccessCard";
import { PANEL_GROUPS } from "./panelLayout";
import { ProfileCard } from "./ProfileCard";
import { SignInCard } from "./SignInCard";

/** Account: who you are, how you sign in, and what your role lets you do. */
export function AccountPanel() {
  return (
    <div className={PANEL_GROUPS}>
      <ProfileCard />
      <SignInCard />
      <AccessCard />
    </div>
  );
}
