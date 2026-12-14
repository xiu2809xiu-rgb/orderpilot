import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { FoundField } from "./foundFields";
import { splitFound } from "./foundFields";
import { FoundFieldRow } from "./FoundFieldRow";
import type { Selection } from "./useFieldSelection";

interface ListProps {
  fields: readonly FoundField[];
  selection: Selection | null;
  onChoose: (field: FoundField) => void;
  onRevealed: (what: "row", n: number) => void;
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
 * ones it is sure of. Each part keeps the server's review order. A part with
 * nothing in it is not drawn, except the "Sure of" heading, which always says
 * how many. "Found" is left to the head, which counts every field with a value.
 */
export function FoundFieldList(props: ListProps) {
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
    </div>
  );
}
