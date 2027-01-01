import { useEffect } from "react";
import i18n from "@/i18n";
import { afterThePage } from "@/lib/pageWait";
import { PALETTE_WORDS } from "./paletteWords";

// The palette (and cmdk) and the session-ended dialog stay out of the entry
// chunk. They are fetched once the first page is there and the browser is idle,
// so Control K and an ended session do not wait for the network. Before that
// they are fetched at the moment they are needed.

/** The palette's part, together with its words: it asks for them itself, but only once it is here. */
export function loadPalette() {
  void i18n.loadNamespaces(PALETTE_WORDS);
  return import("./CommandPalette");
}

/** Brings along what a key or an ended session opens over any page. */
export function useFetchAhead(): void {
  useEffect(
    () =>
      afterThePage(() => {
        void loadPalette().catch(() => undefined);
        void import("../SessionEndedDialog").catch(() => undefined);
      }),
    [],
  );
}
