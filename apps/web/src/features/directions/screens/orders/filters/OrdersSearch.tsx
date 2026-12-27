import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import type { OrdersQuery } from "../ordersQuery";

/** How long after the last key the list follows, in milliseconds. */
const SETTLE = 250;

/**
 * The list's one search, by order, PO number or customer. What is typed shows
 * at once; the list follows a moment after the last key, so typing is never
 * behind the router. A change from elsewhere (a saved view, the way back)
 * replaces what is typed. The magnifier and the words in the field say what it
 * is, so its label is only heard.
 */
export function OrdersSearch({
  value,
  onChange,
}: {
  value: string;
  /** Keep it the same function between renders: a new one starts the wait again. */
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  const [draft, setDraft] = useState(value);
  const pushed = useRef(value);
  useEffect(() => {
    if (value !== pushed.current) {
      pushed.current = value;
      setDraft(value);
    }
  }, [value]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (draft !== pushed.current) {
        pushed.current = draft;
        onChange({ search: draft });
      }
    }, SETTLE);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft, onChange]);
  return (
    <div className="od-search">
      <label htmlFor={id} className="sr-only">
        {t("filters.search")}
      </label>
      <Search aria-hidden="true" />
      <Input
        id={id}
        type="search"
        value={draft}
        placeholder={t("filters.searchHint")}
        // The slash key finds this field (see app/shell/shortcuts.ts).
        data-quick-search=""
        aria-keyshortcuts="/"
        className="od-control"
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
    </div>
  );
}
