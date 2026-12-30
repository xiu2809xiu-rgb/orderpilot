import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { WorkBar } from "@/components/common/WorkBar";
import { prefersReducedMotion } from "@/components/kit/env";
import { Section } from "@/components/parts/Section";

const STEPS = ["text", "type", "fields"] as const;
/** How long the script shows each step, and the full bar before the review opens. */
const STEP_MS = 900;
const SETTLE_MS = 300;

/**
 * The reading of a sample. It is a script, and the card says so: nothing is
 * sent, and the steps are shown one after the other as a real reading takes
 * them, so that it looks the same. With reduced motion there is nothing to
 * watch, and it is short.
 */
export function ReadStage({
  name,
  onDone,
}: {
  /** The file name of the sample. */
  name: string;
  onDone: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const [done, setDone] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that was pressed has left the page with the form.
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    const short = prefersReducedMotion();
    const over = done === STEPS.length;
    const timer = window.setTimeout(
      () => {
        if (over) onDone();
        else setDone(done + 1);
      },
      (over ? SETTLE_MS : STEP_MS) / (short ? 6 : 1),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [done, onDone]);

  return (
    <Section title={name} intro={t("wait.script")} work headingRef={heading}>
      <WorkBar
        label={t("wait.label", { name })}
        now={t(`wait.now.${STEPS[done] ?? "fields"}`)}
        done={done}
        steps={STEPS.length}
      />
    </Section>
  );
}
