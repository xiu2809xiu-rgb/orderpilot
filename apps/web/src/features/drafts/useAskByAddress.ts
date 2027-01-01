import { useEffect, useEffectEvent } from "react";
import { useSearchParams } from "react-router";
import { REVISED_PO } from "@/features/directions/screens/home/homeLinks";

/**
 * A link elsewhere can ask for the request for a revised PO: `?ask=revised-po`.
 * It is answered once the messages are here, because one that is still open is
 * then shown instead of a second one. The word leaves the address with that, so
 * a reload or Back does not ask again. Nothing is stored by it.
 */
export function useAskByAddress(ready: boolean, onAsk: () => void) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("ask") === REVISED_PO;
  const answer = useEffectEvent(() => {
    const rest = new URLSearchParams(params);
    rest.delete("ask");
    setParams(rest, { replace: true });
    onAsk();
  });
  useEffect(() => {
    if (asked && ready) answer();
  }, [asked, ready]);
}
