// The day-night switch of the theme: a small sky whose knob is the sun by day
// and the moon by night. It is our own work, drawn and written for OrderPilot
// (#689, ADR 0062), and it uses no kit code. The idea of such a switch comes
// from the Pixel Day-Night Toggle by Zsolt Kacso
// (https://x.com/kaolti/status/2119151022014894260).
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { byAPerson } from "./byAPerson";
import { Chime } from "./chime";
import { SkyPicture } from "./SkyPicture";
import { useKnobDrag } from "./useKnobDrag";
import "./dayNightSwitch.css";

interface DayNightSwitchProps {
  /** On is day. The switch shows this and keeps no state of its own. */
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Its name for a screen reader. */
  label: string;
  /** Two soft notes when a person switches it, and never for another change. */
  sound?: boolean;
  className?: string;
}

/** A switch to press, to drag, or to use with Space and Enter. */
export function DayNightSwitch({
  checked,
  onCheckedChange,
  label,
  sound = true,
  className,
}: DayNightSwitchProps) {
  const [chime] = useState(() => new Chime());
  useEffect(
    () => () => {
      chime.stop();
    },
    [chime],
  );

  const change = (day: boolean, event: { readonly isTrusted: boolean }) => {
    if (sound && byAPerson(event)) chime.play(day);
    onCheckedChange?.(day);
  };
  const { knob, isEndOfDrag, handlers } = useKnobDrag(checked, change);

  return (
    <button
      ref={knob}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn("dn-switch", className)}
      {...handlers}
      onClick={(event) => {
        if (!isEndOfDrag(event)) change(!checked, event);
      }}
    >
      <SkyPicture />
    </button>
  );
}
