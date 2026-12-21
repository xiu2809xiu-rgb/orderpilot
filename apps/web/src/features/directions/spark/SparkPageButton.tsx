import { Eye, EyeOff } from "lucide-react";
import { lazy, Suspense, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { PreviewState } from "./SparkPagePreview";

// The picture's code, pdf.js included, loads only when a person presses the
// button: drawing a chip asks for nothing.
const SparkPagePreview = lazy(() =>
  import("./SparkPagePreview").then((module) => ({
    default: module.SparkPagePreview,
  })),
);

/**
 * "Show page" under a document chip. Pressing it draws the page Spark read, in
 * the browser, from the file the person may already fetch. The button stays
 * where it is while the picture loads, so focus never moves on its own, and
 * a second press while it loads does nothing: one download for one press.
 */
export function SparkPageButton({
  documentId,
  page,
  label,
  openTo,
}: {
  documentId: string;
  page: number | undefined;
  label: string;
  /** Where the full review page is, or null when this session cannot open it. */
  openTo: string | null;
}) {
  const { t } = useTranslation("directions-spark");
  const [open, setOpen] = useState(false);
  // The press says "loading" at once, so the live region changes text, not appears with it.
  const [state, setState] = useState<PreviewState>("none");
  const loading = state === "loading";
  const region = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={region}
        // aria-disabled and not disabled: a disabled button drops focus in some browsers.
        aria-disabled={loading}
        className="w-fit pointer-coarse:min-h-11 aria-disabled:cursor-progress aria-disabled:opacity-50"
        onClick={() => {
          if (loading) return;
          setState(open ? "none" : "loading");
          setOpen((now) => !now);
        }}
      >
        {open ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        {/* One stable name: aria-expanded says whether the page is shown. */}
        {page === undefined ? t("page.showNoPage") : t("page.show", { page })}
      </Button>
      <p role="status" aria-live="polite" className="sr-only">
        {open && state === "loading" ? t("page.drawing") : null}
        {open && state === "drawn" ? t("page.drawn") : null}
      </p>
      <div id={region}>
        {open ? (
          <Suspense fallback={null}>
            <SparkPagePreview
              documentId={documentId}
              page={page ?? 1}
              label={label}
              openTo={openTo}
              onState={setState}
            />
          </Suspense>
        ) : null}
      </div>
    </div>
  );
}
