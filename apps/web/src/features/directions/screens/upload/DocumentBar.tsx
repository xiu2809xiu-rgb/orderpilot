import { useTranslation } from "react-i18next";
import { WorkBar } from "@/components/common/WorkBar";
import { sizeText } from "@/lib/sizeText";
import type { DocumentWait } from "./readingWait";

/** How far a document is, from the moment its file is sent until it is read. */
export function DocumentBar({
  name,
  wait,
  stalled = false,
}: {
  name: string;
  wait: DocumentWait;
  /** The server could not be asked, so nobody knows whether it still goes on. */
  stalled?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const { doing, done, steps, share, count, running } = wait;
  return (
    <WorkBar
      label={t("wait.label", { name })}
      now={t(`wait.now.${doing}`)}
      done={done}
      steps={steps}
      share={share}
      count={
        count === null
          ? undefined
          : count.of === "pages"
            ? t("wait.page", { page: count.now, total: count.total })
            : t("wait.bytes", {
                sent: sizeText(t, count.now),
                size: sizeText(t, count.total),
              })
      }
      running={running && !stalled}
    />
  );
}
