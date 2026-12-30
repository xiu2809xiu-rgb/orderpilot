import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { z } from "zod";
import { navisionNoSchema } from "@orderpilot/shared";
import type { DocumentRecordState } from "@/components/document-form";
import {
  useMasterDataCustomer,
  useMasterDataItems,
} from "@/lib/api/generated/endpoints/master-data/master-data";
import { hasPermission, useSessionStore } from "@/stores/session";
import { OrderDocument } from "./OrderDocument";
import { ORDER_FORM_WORDS } from "./orderFormWords";
import { SeededOrderPage } from "./SeededOrderPage";

/**
 * Starts an order. A role that may not start one sees why and the page makes no
 * call; the server refuses the write all the same. Whether the role sees prices
 * is read from the server's own answer for an item, so the web holds no copy of
 * who may see them. With `?document=<uuid>` it starts from a confirmed PO, and
 * with `?customer=<number>` from that customer.
 */
export default function NewOrderPage() {
  const { t } = useTranslation(ORDER_FORM_WORDS);
  // A value that is not a uuid is ignored, and the plain new-order form opens.
  const [params] = useSearchParams();
  const documentId = z.uuid().safeParse(params.get("document")).data ?? null;
  // A confirmed PO names its own customer, so it wins.
  const customerNo = documentId
    ? null
    : (navisionNoSchema.safeParse(params.get("customer")).data ?? null);
  const allowed = hasPermission(
    useSessionStore((state) => state.session),
    "orders.create",
  );
  const items = useMasterDataItems(
    { pageSize: 1 },
    { query: { enabled: allowed } },
  );
  // Only a start: a number that is not there, or a read that fails, opens the
  // plain form. Once the form is open, a later answer changes nothing in it.
  const startsWith = customerNo !== null && allowed;
  const start = useMasterDataCustomer(customerNo ?? "", {
    query: { enabled: startsWith, retry: false },
  });
  const priceMasked = items.data?.data[0]?.unitPrice.masked ?? false;
  // Only a first read that fails is an error here. A later one takes nothing
  // away: the form that is open holds what the person typed.
  const failed = items.isLoadingError;
  if (documentId && allowed && !failed) {
    return (
      <SeededOrderPage
        key={documentId}
        documentId={documentId}
        priceMasked={items.isPending ? undefined : priceMasked}
      />
    );
  }
  let state: DocumentRecordState | undefined;
  if (!allowed) state = { kind: "denied", description: t("form.denied") };
  else if (items.isPending || (startsWith && !start.isFetched)) {
    state = { kind: "loading", fresh: true };
  } else if (failed) {
    state = {
      kind: "error",
      error: items.error,
      onRetry: () => void items.refetch(),
    };
  }
  const customer = start.data?.data;
  return (
    <OrderDocument
      key={`${state?.kind ?? "ready"} ${customerNo ?? ""}`}
      record={null}
      customer={customer ? { number: customer.no, name: customer.name } : null}
      {...(state ? { state } : {})}
      priceMasked={priceMasked}
      readOnly={null}
      onReload={() => undefined}
    />
  );
}
