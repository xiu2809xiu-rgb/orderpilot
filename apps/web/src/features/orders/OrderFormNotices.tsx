import { FromPoPanel } from "./FromPoPanel";
import { OrderNotices, type ReadOnlyReason } from "./OrderNotices";
import type { OrderNotice } from "./OrderNotices";
import type { OrderForm } from "./orderFormValues";
import type { SeededOrder } from "./useSeededOrder";
import type { usePoRevision } from "./usePoRevision";

/**
 * Everything the order form says before its fields: for a form started from a
 * PO, the panel of what the PO held, then what the last save learned, the
 * revision panel and why a page is read-only.
 */
export function OrderFormNotices({
  form,
  seeded,
  locked,
  notice,
  readOnly,
  revision,
  onReload,
}: {
  form: OrderForm;
  seeded: SeededOrder | null;
  /** True while the form cannot be changed. */
  locked: boolean;
  notice: OrderNotice | null;
  readOnly: ReadOnlyReason | null;
  revision: ReturnType<typeof usePoRevision>;
  onReload: () => void;
}) {
  return (
    <div className="space-y-s1">
      {seeded ? (
        <FromPoPanel
          form={form}
          seeded={seeded}
          locked={locked}
          onReload={onReload}
        />
      ) : null}
      <OrderNotices
        notice={notice}
        readOnly={readOnly}
        revision={revision}
        onReload={() => {
          // Drops the typed draft first, or the reload would bring it back.
          form.reset();
          onReload();
        }}
      />
    </div>
  );
}
