import { FileText } from "lucide-react";
import { Link } from "react-router";

/**
 * The customer PO an order was made from, as a row. The owner of the upload
 * gets a link to the document; anyone else reads the sentence only, because
 * the file and its name are not theirs to see. The words come from the page
 * that draws the row, in its own namespace.
 */
export function OrderSourceRow({
  name,
  href,
  detail,
}: {
  name: string;
  /** Null for anyone but the uploader. */
  href: string | null;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-s1 text-sm">
      <FileText
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium break-words">
          {href ? (
            <Link to={href} className="underline underline-offset-2">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p className="text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}
