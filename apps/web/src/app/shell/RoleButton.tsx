import { UserCog } from "lucide-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * The top bar's button that opens the demo roles. It is a part of its own so
 * that the bar can keep its place, unseen, until the server has said whether
 * this is a demo: without it the other buttons of the bar jump aside.
 */
export function RoleButton(props: ComponentProps<typeof Button>) {
  const { t } = useTranslation();
  return (
    <Button variant="outline" size="sm" className="dx-bar-role" {...props}>
      <UserCog aria-hidden="true" />
      {/* Icon only on a phone, so the trail keeps room for the record number. */}
      <span className="max-sm:sr-only">{t("demo.switcher")}</span>
    </Button>
  );
}
