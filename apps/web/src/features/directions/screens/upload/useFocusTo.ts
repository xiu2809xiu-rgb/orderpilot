import { useCallback, useEffect, useState } from "react";

/**
 * Sends focus to a control by its id, once what it goes to is drawn, or to
 * `orElse` when the control is not there. A decision removes the button that
 * was pressed, and focus would fall to the page body. Asking for the same id
 * twice moves focus twice.
 */
export function useFocusTo(): (id: string, orElse?: string) => void {
  const [to, setTo] = useState<{
    id: string;
    orElse: string | undefined;
    n: number;
  } | null>(null);
  useEffect(() => {
    if (!to) return;
    const page = globalThis.document;
    const target =
      page.getElementById(to.id) ??
      (to.orElse ? page.getElementById(to.orElse) : null);
    target?.focus();
  }, [to]);
  return useCallback((id: string, orElse?: string) => {
    setTo((before) => ({ id, orElse, n: (before?.n ?? 0) + 1 }));
  }, []);
}
