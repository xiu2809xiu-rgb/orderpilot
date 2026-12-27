import { Check } from "lucide-react";
import { Tabs } from "radix-ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { focusByPress } from "@/components/ui/pressFocus";
import { Skeleton } from "@/components/ui/skeleton";
import type { Journey } from "../../order/journeyModel";
import { journeyDetails } from "../../order/journeyText";

/**
 * An order's nine steps on one line, each a mark to press, and the details of
 * the one chosen under it. It opens on the step the order is at. They are tabs,
 * so the arrow keys walk along the line, and a screen reader hears each step by
 * its number, its name and whether it is done.
 */
export function StepLine({
  journey,
  late = false,
  settling = false,
}: {
  journey: Journey;
  /** The order has run past a date, so the step it is at is marked in red. */
  late?: boolean;
  /** Who finished a step, and when, is still on its way: the line of each step waits for it. */
  settling?: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const { t: tp } = useTranslation("directions-parts");
  const total = journey.steps.length;
  // Until a person picks one it is the order's own step, so it follows an order that moves on.
  const [picked, setPicked] = useState<number | null>(null);
  const chosen = picked ?? Math.min(journey.current, total);
  const details = journeyDetails(t, journey);
  const steps = journey.steps.map((step) => {
    const isLate = late && step.state === "now";
    return {
      ...step,
      isLate,
      value: String(step.position),
      name: tp(`journey.sales.${step.id}`),
      word: tp(`journey.state.${isLate ? "late" : step.state}`),
    };
  });
  return (
    <Tabs.Root
      value={String(chosen)}
      onValueChange={(value) => {
        setPicked(Number(value));
      }}
      className="pk-steps"
    >
      <Tabs.List aria-label={tp("journey.flows.sales")} className="pk-line">
        {steps.map((step) => (
          <Tabs.Trigger
            key={step.id}
            value={step.value}
            className="pk-step"
            onMouseDown={focusByPress}
            data-step={step.state}
            data-late={step.isLate || undefined}
            aria-current={step.state === "now" ? "step" : undefined}
            aria-label={t("peek.step", {
              n: step.position,
              total,
              name: step.name,
              state: step.word,
            })}
          >
            <span className="pk-mark numeral" aria-hidden="true">
              {step.state === "done" ? <Check /> : step.position}
            </span>
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {steps.map((step) => (
        <Tabs.Content
          key={step.id}
          value={step.value}
          className="pk-detail fs-14"
        >
          <p className="fs-16 font-semibold">{step.name}</p>
          <div className="pk-detail-line">
            <span
              className={
                step.isLate ? "font-medium text-destructive" : "font-medium"
              }
            >
              {step.word}
            </span>
            {settling ? (
              <Skeleton className="h-4 w-44" />
            ) : details[step.position] ? (
              <span className="text-muted-foreground">
                {details[step.position]}
              </span>
            ) : null}
          </div>
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
