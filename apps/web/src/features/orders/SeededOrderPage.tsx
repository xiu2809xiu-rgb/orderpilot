import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentRecordState } from "@/components/document-form";
import { ApiError } from "@/lib/api/errors";
import { useOrdersSeed } from "@/lib/api/generated/endpoints/orders/orders";
import { useFirstWait } from "@/lib/useFirstWait";
import { askedItems, useLineFactsComing } from "./lineFacts";
import { OrderDocument } from "./OrderDocument";
import { SeededOrderRefusal } from "./SeededOrderRefusal";
import { seedRefusalOf } from "./seedRefusal";
import { useSeededOrder } from "./useSeededOrder";
import type { OrderSeed } from "./seededOrderValues";

function SeededForm({
  seed,
  priceMasked,
  onReload,
}: {
  seed: OrderSeed;
  priceMasked: boolean;
  onReload: () => void;
}) {
  const seeded = useSeededOrder(seed);
  return (
    <OrderDocument
      record={null}
      priceMasked={priceMasked}
      readOnly={null}
      onReload={onReload}
      seeded={seeded}
    />
  );
}

/**
 * A new order started from a confirmed PO. It asks for the seed once and
 * draws one of its states: loading, a refusal with its way on, a seed that is
 * blocked, a document that is not there or not the person's, and the form,
 * which opens with what the server knows of its lines. It also waits for the
 * page around it to know whether prices are masked: with one placeholder for
 * all of that, no block goes only to come again.
 * Once the form is drawn it stays, whatever a later refetch says: the save
 * refetches everything, and the form must outlive an answer that now says the
 * order is made. Reload asks again, and then shows what the server says.
 */
export function SeededOrderPage({
  documentId,
  priceMasked,
}: {
  documentId: string;
  /** Undefined until the server has said it. */
  priceMasked: boolean | undefined;
}) {
  const { t } = useTranslation("orders");
  const query = useOrdersSeed(documentId, {
    query: { retry: false, refetchOnWindowFocus: false },
  });
  const [reloadFailed, setReloadFailed] = useState(false);
  const reload = () => {
    void query.refetch().then((result) => {
      setReloadFailed(result.isError);
    });
  };
  const seed = query.data?.data;
  const opening = seed && !seed.blocked ? seed : null;
  const coming = useLineFactsComing({
    itemNos: askedItems(
      opening?.lines.flatMap((line) => line.item.matchedNo ?? []) ?? [],
    ),
    customerNo: opening?.customer.matchedNo ?? "",
    priceMasked: priceMasked ?? true,
  });
  // A try that failed does not end the wait: the next one brings the first seed.
  const settling = useFirstWait(!seed || coming || priceMasked === undefined);
  if (seed && priceMasked !== undefined && !reloadFailed && !settling) {
    if (seed.blocked) {
      return (
        <SeededOrderRefusal
          documentId={documentId}
          refusal={null}
          blocked={seed}
        />
      );
    }
    return (
      <SeededForm
        key={`${seed.document.id}:${String(seed.document.version)}`}
        seed={seed}
        priceMasked={priceMasked}
        onReload={reload}
      />
    );
  }
  const error: unknown = query.error;
  const refusal = seedRefusalOf(error);
  if (refusal && refusal.code !== "document_gone") {
    return (
      <SeededOrderRefusal
        documentId={documentId}
        refusal={refusal}
        blocked={null}
      />
    );
  }
  let state: DocumentRecordState = {
    kind: "loading",
    fresh: true,
    notices: true,
  };
  if (query.isError) {
    if (error instanceof ApiError && error.status === 404) {
      state = { kind: "notFound", description: t("fromPo.states.notFound") };
    } else if (error instanceof ApiError && error.status === 403) {
      state = { kind: "denied", description: t("fromPo.states.denied") };
    } else {
      state = {
        kind: "error",
        error,
        onRetry: () => {
          setReloadFailed(false);
          void query.refetch();
        },
      };
    }
  }
  return (
    <OrderDocument
      record={null}
      state={state}
      priceMasked={priceMasked ?? true}
      readOnly={null}
      onReload={reload}
    />
  );
}
