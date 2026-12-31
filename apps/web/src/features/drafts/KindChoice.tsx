import { DRAFT_KINDS, type DraftKind } from "@orderpilot/shared";
import { Circle, CircleDot } from "lucide-react";
import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

/** What a message is about, one card for each kind. */
export function KindChoice({
  labelledBy,
  kind,
  onKind,
  chosenRef,
}: {
  labelledBy: string;
  kind: DraftKind;
  onKind: (kind: DraftKind) => void;
  chosenRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation("drafts");
  const id = useId();
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={kind}
      onValueChange={(next) => {
        const found = DRAFT_KINDS.find((one) => one === next);
        if (found) onKind(found);
      }}
    >
      {DRAFT_KINDS.map((one) => (
        <RadioGroupItem
          key={one}
          ref={one === kind ? chosenRef : undefined}
          value={one}
          aria-labelledby={`${id}-${one}`}
          aria-describedby={`${id}-${one}-help`}
          className="flex w-full cursor-pointer items-start gap-3 rounded-md border p-s2 text-left data-[state=checked]:border-primary data-[state=checked]:bg-accent"
        >
          {one === kind ? (
            <CircleDot
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-primary"
            />
          ) : (
            <Circle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
          )}
          <span className="space-y-1">
            <span id={`${id}-${one}`} className="fs-14 block font-medium">
              {t(`kind.${one}`)}
            </span>
            <span
              id={`${id}-${one}-help`}
              className="fs-14 block text-muted-foreground"
            >
              {t(`help.${one}`)}
            </span>
          </span>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}
