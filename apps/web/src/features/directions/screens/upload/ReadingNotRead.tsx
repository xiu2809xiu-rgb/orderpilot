import { DOCUMENT_EXTRACTION_LIMITS } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { TraceLine } from "./TraceLine";

/**
 * A document whose fields were not read, and that is no fault of the reader's:
 * it is too long, it has too many item lines, or the data rule does not allow
 * it to be sent on. The reason is said in words, with its code and trace id to
 * quote. There is no Try again, since reading it again would end the same way.
 * The limits in the words are the ones the server holds.
 */
export function ReadingNotRead({
  document,
  code,
}: {
  document: DocumentsRead200Data;
  code: string;
}) {
  const { t } = useTranslation("directions-intake");
  // A picture the data rule held back was never read: its words are not "the text was read".
  const picture = document.vision !== null && document.counts === null;
  const group =
    document.status === "BLOCKED_BY_POLICY"
      ? picture
        ? "blockedPicture"
        : "blocked"
      : "unsupported";
  return (
    <Alert>
      <AlertTitle>{t("readText.notRead.title")}</AlertTitle>
      <AlertDescription>
        {t(`readText.${group}.${code}`, {
          pages: DOCUMENT_EXTRACTION_LIMITS.maxPages,
          characters:
            DOCUMENT_EXTRACTION_LIMITS.maxCharacters.toLocaleString("en"),
          lines: DOCUMENT_EXTRACTION_LIMITS.maxLines,
        })}
      </AlertDescription>
      <AlertDescription>
        <span className="flex flex-wrap items-center gap-s2">
          <span>{t("readText.notRead.code")}</span>
          <code data-numeric>{code}</code>
          <CopyButton value={code} what={t("readText.notRead.code")} />
        </span>
      </AlertDescription>
      <AlertDescription>{t("readText.notRead.stored")}</AlertDescription>
      <TraceLine traceId={document.traceId} />
    </Alert>
  );
}
