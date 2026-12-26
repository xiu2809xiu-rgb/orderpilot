import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Logo } from "../Logo";

/** Spectra's mark and the product's name, at the top of the panel. The mark stays when the panel is a rail. */
export function Brand({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <Logo className="size-9" />
      <span className={cn("fs-20", collapsed && "sr-only")}>
        {t("app.name")}
      </span>
    </span>
  );
}
