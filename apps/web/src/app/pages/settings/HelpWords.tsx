import { useTranslation } from "react-i18next";
import { GLOSSARY_KEYS } from "@/components/common/glossary";

/**
 * The abbreviations and phrases of the screens, with what each means. The
 * texts are in the `components` namespace, which the panel asks for, so the
 * page waits for them as it waits for its own words.
 */
export function HelpWords() {
  const { t: words } = useTranslation("components");
  return (
    <dl className="fs-14 grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {GLOSSARY_KEYS.map((key) => {
        const long = words(`glossary.${key}.long`, { defaultValue: "" });
        const meaning = words(`glossary.${key}.meaning`);
        return (
          <div key={key}>
            <dt className="font-medium">{words(`glossary.${key}.term`)}</dt>
            <dd className="text-muted-foreground">
              {long ? `${long}. ${meaning}` : meaning}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
