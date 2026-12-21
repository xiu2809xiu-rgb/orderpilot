import { Check, Circle, CircleSlash, Loader2, OctagonX } from "lucide-react";
import { useTranslation } from "react-i18next";

/** One step as the server reports it. */
export interface ReadingStep {
  key: "stored" | "read" | "type" | "fields";
  state: "done" | "active" | "waiting" | "stopped";
}

/**
 * The steps a stored document goes through, with each state said in words as
 * well as shown, so that nothing rests on colour or on an icon. A step that
 * stopped is red only when the document failed or was refused: a document
 * that was stored and not read (too long, or not allowed to be sent on) is not
 * a fault, so its stopped step keeps a neutral icon and the same word.
 */
export function ReadingSteps({
  steps,
  name,
  failed = false,
}: {
  steps: readonly ReadingStep[];
  name: string;
  failed?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <ol
      aria-label={t("readText.stepsLabel", { name })}
      className="flex flex-col gap-2"
    >
      {steps.map((step) => (
        <li key={step.key} className="fs-14 flex items-center gap-2">
          {step.state === "done" ? (
            <Check aria-hidden="true" className="size-4 text-success" />
          ) : step.state === "active" ? (
            <Loader2
              aria-hidden="true"
              className="size-4 motion-safe:animate-spin"
            />
          ) : step.state === "stopped" ? (
            failed ? (
              <OctagonX
                aria-hidden="true"
                className="size-4 text-destructive"
              />
            ) : (
              <CircleSlash
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
            )
          ) : (
            <Circle
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
          )}
          <span>{t(`readText.steps.${step.key}`)}</span>
          <span className="text-muted-foreground">
            {t(`readText.states.${step.state}`)}
          </span>
        </li>
      ))}
    </ol>
  );
}
