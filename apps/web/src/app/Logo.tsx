import { cn } from "@/lib/utils";

// Wherever the mark stands, words say the same: the name "OrderPilot" beside it,
// or in the rail and on the loading screen words that a screen reader hears. So
// an empty alt says that the picture adds nothing. It is a constant because the
// text check in i18n.test.ts reads any literal alt as text.
const DECORATIVE = "";

/**
 * Spectra's mark on a white tile, from the one file that the browser tab and the
 * loading screen of index.html use too. The client gave us its logo
 * (docs/design/brand): never redraw it, recolour it or tint it with a token. The
 * tile stays white in the dark theme, because the grey half of the mark would
 * sink into the navy. `className` gives the size.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <img
      src="/spectra-mark.svg"
      alt={DECORATIVE}
      width={160}
      height={160}
      className={cn("brand-tile shrink-0", className)}
    />
  );
}
