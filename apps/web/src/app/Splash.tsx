import { useTranslation } from "react-i18next";
import { Logo } from "./Logo";
import { RouteSkeleton } from "./shell/skeletons/RouteSkeleton";
import { useInShell } from "./shell/inShell";

/**
 * Shown while the app asks who is signed in, and while a page chunk loads.
 * Below the signed-in shell it is the shape of the page that is coming; outside
 * it, a mark on the ground, which is the body's own, so nothing jumps when the
 * shell arrives.
 */
export function Splash() {
  const { t } = useTranslation();
  if (useInShell()) return <RouteSkeleton />;
  return (
    <div className="boot-splash" role="status">
      <Logo />
      <span className="sr-only">{t("shell.loading")}</span>
    </div>
  );
}
