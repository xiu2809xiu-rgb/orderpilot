// The sign-in scene: an aurora field with a ringed globe and a grid floor. It
// is our own WebGL2 work, written for OrderPilot from a description of the
// effect (#532). It uses no kit code.
import { useMemo, useRef, type CSSProperties, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { GlCanvas } from "./canvas/GlCanvas";
import { useTokenRgb } from "./canvas/useTokenRgb";
import { DEPTH_FIELD_FRAGMENT } from "./DepthField.shader";

interface DepthFieldProps {
  /** Pointer in -1 to 1, y up. Read each frame, so it never re-renders. */
  pointer?: RefObject<{ x: number; y: number }>;
  /** Holds the picture still: a person's Pause button. */
  paused?: boolean;
  /** CSS custom property names: ink, glow, sky. */
  tokens: readonly [string, string, string];
  className?: string;
}

// A still frame at a moment with stars, ring light and curtains all in view.
const STILL_TIME = 24;
// Each frame covers this share of the gap, so layers glide instead of jumping.
const EASE = 0.08;
// In the order of the tokens: ink, glow, sky.
const COLOUR_UNIFORMS = ["uBase", "uTeal", "uBlue"];
const CENTRE = { x: 0, y: 0 };

export function DepthField({
  pointer,
  paused = false,
  tokens,
  className,
}: DepthFieldProps) {
  const colours = useTokenRgb(tokens);
  const smoothed = useRef({ x: 0, y: 0 });

  const fallback = useMemo<CSSProperties>(() => {
    const [inkName, glowName, skyName] = tokens;
    const mix = (name: string, share: string) =>
      `color-mix(in srgb, var(${name}) ${share}%, transparent)`;
    return {
      backgroundColor: `var(${inkName})`,
      backgroundImage: [
        `radial-gradient(42% 34% at 50% 64%, ${mix(glowName, "42")}, transparent)`,
        `radial-gradient(55% 50% at 85% 5%, ${mix(skyName, "28")}, transparent)`,
      ].join(", "),
    };
  }, [tokens]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        className,
      )}
    >
      <GlCanvas
        fragment={DEPTH_FIELD_FRAGMENT}
        draw={(gl, uniform) => {
          const goal = pointer?.current ?? CENTRE;
          const now = smoothed.current;
          now.x += EASE * (goal.x - now.x);
          now.y += EASE * (goal.y - now.y);
          colours.forEach((rgb, index) => {
            gl.uniform3f(uniform(COLOUR_UNIFORMS[index] ?? ""), ...rgb);
          });
          gl.uniform2f(uniform("uLook"), now.x, now.y);
        }}
        redrawKey={JSON.stringify(colours)}
        stillTime={STILL_TIME}
        paused={paused}
        fallback={fallback}
      />
    </div>
  );
}
