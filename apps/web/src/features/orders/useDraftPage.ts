import type { SalesOrderDetail } from "@orderpilot/shared";
import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import i18n from "@/i18n";
import { deferredModule, useDeferredModule } from "@/lib/deferred";
import { askedItems, useLineFactsComing } from "./lineFacts";
import { ORDER_FORM_WORDS } from "./orderFormWords";

/** The form, its grid and their words are needed only while an order is still being entered. */
const draftPage = deferredModule(async () => {
  const [page] = await Promise.all([
    import("./DraftOrderPage"),
    i18n.loadNamespaces(ORDER_FORM_WORDS),
  ]);
  return page;
});

/**
 * The page of a draft, once its code is here and what the server knows of its
 * lines too. Until then the caller goes on drawing what stands there.
 * `React.lazy` would take that away and put the route's placeholder in its
 * place, for 300 ms at least. As there, code that cannot be fetched is an
 * error of the page.
 */
export function useDraftPage(
  draft: SalesOrderDetail | null,
): ComponentType | undefined {
  const page = useDeferredModule(draftPage)?.default;
  const [failed, setFailed] = useState<Error | null>(null);
  const needed = draft !== null;
  useEffect(() => {
    if (!needed) return;
    let here = true;
    draftPage.load().catch((error: unknown) => {
      if (here) {
        setFailed(error instanceof Error ? error : new Error("not loaded"));
      }
    });
    return () => {
      here = false;
    };
  }, [needed]);

  const coming = useLineFactsComing({
    itemNos: askedItems(draft?.lines.map((line) => line.itemNo) ?? []),
    customerNo: draft?.customerNo ?? "",
    priceMasked: draft?.amount.masked ?? false,
  });
  // The draft whose form is on the screen. It stays there when its lines
  // change and a save makes them ask for other items.
  const [open, setOpen] = useState<string | null>(null);
  const orderNo = draft?.orderNo ?? null;
  if (page && !coming && orderNo !== open) setOpen(orderNo);

  if (!needed) return undefined;
  if (failed) throw failed;
  return orderNo === open ? page : undefined;
}
