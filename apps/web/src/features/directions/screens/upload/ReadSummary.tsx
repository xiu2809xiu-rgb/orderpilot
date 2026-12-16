import { useTranslation } from "react-i18next";
import { AlertDescription } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { PageView } from "./pdf/PageView";
import { ReadAlert } from "./ReadAlert";

/**
 * A document that was read before its fields were: what the server found, and
 * the stored file drawn below it, a page at a time. `demo` is true for one of
 * the two sample files, whose scripted review follows, labelled as a demo, and
 * whose button comes after the page.
 */
export function ReadSummary({
  document,
  demo,
  onDemo,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  onDemo: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  if (!document.counts) return null;
  return (
    <div className="flex flex-col gap-4">
      <ReadAlert counts={document.counts}>
        <AlertDescription>
          {demo ? t("readText.demoNote") : t("readText.fieldsLater")}
        </AlertDescription>
      </ReadAlert>
      <PageView documentId={document.id} name={document.name} />
      {demo ? (
        <div>
          <Button
            type="button"
            onClick={onDemo}
            className="pointer-coarse:h-11"
          >
            {t("readText.demoOpen")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
