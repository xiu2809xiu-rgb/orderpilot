import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useUploadEntry } from "@/app/shell/demoParts";
import { formatDayTime } from "@/lib/format";
import { PoCustomerMatch } from "./PoCustomerMatch";
import { PoLineMatch } from "./PoLineMatch";
import { PoRefusalNotice } from "./PoRefusalNotice";
import { PoWarnings } from "./PoWarnings";
import { documentPath, seededLineId } from "./seededOrderValues";
import type { OrderForm } from "./orderFormValues";
import type { SeededOrder } from "./useSeededOrder";

/**
 * "From the PO": what the order form was started from and what still needs a
 * person. It shows the document (who confirmed it, when, and a link back), the
 * customer match, each PO line against the item it matched, the warnings with
 * the box that says they were checked, and the last refusal of a save. It is
 * context for the fields below it, and the buttons write into those fields.
 */
export function FromPoPanel({
  form,
  seeded,
  locked,
  onReload,
}: {
  form: OrderForm;
  seeded: SeededOrder;
  /** The revision panel is open, so nothing in the form can change. */
  locked: boolean;
  onReload: () => void;
}) {
  const { t } = useTranslation("orders");
  const { seed } = seeded;
  const { document } = seed;
  // The document page is a demo part: where it is not open, the name stays plain text.
  const canOpen = useUploadEntry();
  const when = formatDayTime(document.confirmedAt);
  return (
    <section
      aria-labelledby="from-po-title"
      className="space-y-s2 rounded-md border px-s2 py-s2 text-sm"
    >
      <div className="space-y-1">
        <h2 id="from-po-title" className="font-medium">
          {t("fromPo.title")}
        </h2>
        <p className="measure text-muted-foreground">
          {document.confirmedByName
            ? t("fromPo.source", {
                file: document.fileName,
                name: document.confirmedByName,
                time: when,
              })
            : t("fromPo.sourceNoName", {
                file: document.fileName,
                time: when,
              })}
          {canOpen ? (
            <>
              {" "}
              <Link
                to={documentPath(document.id)}
                className="underline underline-offset-2"
              >
                {t("fromPo.openDocument")}
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <PoCustomerMatch form={form} customer={seed.customer} locked={locked} />
      <div className="space-y-s1">
        <h3 className="font-medium">{t("fromPo.lines.title")}</h3>
        <ul className="space-y-s1">
          {seed.lines.map((line) => (
            <PoLineMatch
              key={line.lineIndex}
              form={form}
              line={line}
              lineId={seededLineId(document.id, line.lineIndex)}
              locked={locked}
            />
          ))}
        </ul>
      </div>
      {seed.problems.length > 0 ? (
        <ul className="list-disc pl-4 text-muted-foreground">
          {seed.problems.map((problem) => (
            <li key={problem}>{t(`fromPo.problems.document.${problem}`)}</li>
          ))}
        </ul>
      ) : null}
      <PoWarnings seeded={seeded} />
      {seeded.refusal ? (
        <PoRefusalNotice
          refusal={seeded.refusal}
          documentId={document.id}
          canOpen={canOpen}
          onReload={onReload}
        />
      ) : null}
    </section>
  );
}
