import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lineDraftOptions, type PriceMask } from "@/components/lines-grid";
import type { DocumentTabsSpec } from "@/components/document-form";
import type { AttachmentItem } from "@/components/document-form";
import { AttachFooter } from "./AttachFooter";
import { AttachListError } from "./AttachListError";
import type { ReadOnlyReason } from "./OrderNotices";
import { draftKeyOf, tabsOf } from "./orderDocumentParts";
import type { SeededOrder } from "./useSeededOrder";
import { useOrderAttachments } from "./useOrderAttachments";
import { useOrderSourceView } from "./useOrderSourceView";

/**
 * The pieces the order form hands the document template that depend on how
 * the form began: the price mask, the key and options of its draft, the
 * attachments of its footer and its tabs. A form started from a PO has a draft
 * of its own, tied to the document's version, so a draft typed against a
 * document that was reopened and confirmed again never covers the new seed.
 */
export function useOrderParts(options: {
  orderNo: string | null;
  readOnly: ReadOnlyReason | null;
  priceMasked: boolean;
  seeded: SeededOrder | null;
  /** The customer a new order started with, or null. */
  customerNo: string | null;
}): {
  priceMask: PriceMask | null;
  draftKey: string;
  draftOptions: ReturnType<typeof lineDraftOptions> & { version?: number };
  attachments: readonly AttachmentItem[];
  /** The Attach button, on a saved draft only: a closed order takes no file from this page. */
  attach: ReactNode;
  tabs: DocumentTabsSpec;
} {
  const { orderNo, readOnly, priceMasked, seeded, customerNo } = options;
  const { t } = useTranslation("orders");
  const source = useOrderSourceView(orderNo, seeded);
  const files = useOrderAttachments(seeded ? null : orderNo);
  const priceMask = useMemo<PriceMask | null>(
    () =>
      priceMasked
        ? { reason: "price", visibleTo: t("form.lines.visibleTo") }
        : null,
    [priceMasked, t],
  );
  // A poll writes the stock and the unit into the form, and neither is the
  // person's to keep: they are left out so a poll never writes a draft.
  const draftVersion = seeded?.draftVersion;
  const draftOptions = useMemo(() => {
    const base = lineDraftOptions("lines", priceMasked);
    return {
      ...base,
      exclude: [...(base.exclude ?? []), "lines.*.unit"],
      ...(draftVersion === undefined ? {} : { version: draftVersion }),
    };
  }, [priceMasked, draftVersion]);
  return {
    priceMask,
    draftKey: seeded
      ? seeded.draftKey
      : draftKeyOf(orderNo, readOnly, customerNo),
    draftOptions,
    attachments: [...source.attachments, ...files.items],
    attach:
      orderNo !== null && seeded === null ? (
        <>
          {files.error === null ? null : (
            <AttachListError error={files.error} onRetry={files.retry} />
          )}
          {readOnly === null ? <AttachFooter orderNo={orderNo} /> : null}
        </>
      ) : null,
    tabs: tabsOf(
      t,
      orderNo,
      source.documentsTab || files.rows ? (
        <div className="space-y-s2">
          {source.documentsTab}
          {files.rows}
        </div>
      ) : null,
    ),
  };
}
