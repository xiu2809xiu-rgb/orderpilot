import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { FoundField } from "./foundFields";
import { splitFound } from "./foundFields";
import { FoundFieldRow } from "./FoundFieldRow";
import { isDropped } from "./reviewState";
import type { RowReview } from "./reviewTypes";
import type { Selection } from "./useFieldSelection";

interface ListProps {
  fields: readonly FoundField[];
  selection: Selection | null;
  onChoose: (field: FoundField) => void;
  onRevealed: (what: "row", n: number) => void;
  /** The item lines the person marked "Not a line": their fields are shown dimmed. */
  dropped: ReadonlySet<number>;
  /** What a row needs to let a person decide its field; absent when they may not, or it is confirmed. */
  rowReview?: (field: FoundField) => RowReview | undefined;
  /** What ends the card: the item lines, and Confirm the document. */
  children?: ReactNode;
}

const HEADING =
  "fs-14 border-b border-border bg-muted/50 px-3 py-1.5 font-semibold text-foreground";

function Part({
  title,
  fields,
  first,
  ...rest
}: ListProps & { title: string; first: boolean }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className={`${HEADING} ${first ? "" : "border-t"}`}>
        {title}
      </h3>
      <ul>
        {fields.map((field) => (
          <FoundFieldRow
            key={field.id}
            field={field}
            selection={rest.selection}
            dropped={isDropped(field, rest.dropped)}
            review={rest.rowReview?.(field)}
            onChoose={() => {
              rest.onChoose(field);
            }}
            onRevealed={rest.onRevealed}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * The fields the reader found, in two parts: the ones to check first, then the
 * rest. Each part keeps the server's review order. A part with nothing in it is
 * not drawn, except the heading of the rest, which always says how many. "Found" is left to the head, which counts every field with a value.
 */
export function FoundFieldList({ children, ...props }: ListProps) {
  const { t } = useTranslation("directions-intake");
  const { toCheck, found } = splitFound(props.fields);
  return (
    <div
      role="group"
      aria-label={t("found.list.label")}
      className="flex flex-col border border-border bg-card"
      style={{ borderRadius: "var(--radius-control)" }}
    >
      {toCheck.length > 0 ? (
        <Part
          {...props}
          title={t("found.list.toCheck", { count: toCheck.length })}
          fields={toCheck}
          first
        />
      ) : null}
      <Part
        {...props}
        title={t("found.list.sure", { count: found.length })}
        fields={found}
        first={toCheck.length === 0}
      />
      {children}
    </div>
  );
}
