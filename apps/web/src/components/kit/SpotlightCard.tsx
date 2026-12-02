// Kit: React Bits / SpotlightCard. Licence: MIT with the Commons Clause. Adapted to OrderPilot's tokens.
import {
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent,
} from "react";
import { cn } from "@/lib/utils";
import { useStill } from "./env";
import { usePressTilt } from "./pressTilt";
import "./kit.css";

type SpotlightCardProps = HTMLAttributes<HTMLDivElement> & {
  /** CSS colour of the light: the accent by default. */
  spotlightColor?: string;
  /** Strength of the light, 0 to 1. */
  intensity?: number;
  /** Radius of the light, in pixels. */
  size?: number;
  /**
   * The card is one target (its whole face is one link) and answers a press:
   * it tilts toward the press point, shrinks a little, gathers its light under
   * the finger and springs back. Only for a card that does something when
   * pressed, never for a tile that holds controls or a figure to read.
   */
  press?: boolean;
};

/** The first thing in a card that a press should open. */
const TARGET = "a[href], button";

/**
 * A card with a soft light that follows the pointer, lighting the surface and
 * its edge. It is for a card people hover to explore (a KPI tile), never for
 * a table row. It only responds to a pointer: the light is not an animation,
 * so there is nothing to pause, and under reduced motion it is switched off.
 * It sets only a surface and an overlay; the design's card look
 * (`dx-card`) stays underneath.
 *
 * With `press`, the card sits in a wrapper that never moves, and the face
 * inside it is what tilts (see `usePressTilt`), so the link's hit box stays
 * where the finger found it. The wrapper takes the pointer handlers and the
 * face keeps the rest of the props.
 */
export function SpotlightCard({
  spotlightColor = "var(--ring)",
  intensity = 0.16,
  size = 220,
  press = false,
  className,
  style,
  children,
  onPointerMove,
  onPointerLeave,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  ...props
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const still = useStill();
  const tilt = usePressTilt(ref, press);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event);
    tilt.move(event);
    const node = ref.current;
    if (!node || still || event.pointerType === "touch") return;
    const box = node.getBoundingClientRect();
    node.style.setProperty(
      "--kit-spot-x",
      `${String(event.clientX - box.left)}px`,
    );
    node.style.setProperty(
      "--kit-spot-y",
      `${String(event.clientY - box.top)}px`,
    );
    node.style.setProperty("--kit-spot-on", "1");
  };
  const leave = (event: PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event);
    if (!tilt.release(event)) return;
    ref.current?.style.setProperty("--kit-spot-on", "0");
  };
  // The shrunk face leaves a sliver at its edge where a press that began on
  // the link ends on the wrapper or on the face's own 1 px border (a touch in
  // Edge lands there), and a click on either would open nothing.
  // A listener, not a prop: the wrapper is not a control, it only hands the click on.
  useEffect(() => {
    const node = wrapper.current;
    if (!press || !node) return;
    const forward = (event: Event) => {
      if (event.target === node || event.target === ref.current)
        node.querySelector<HTMLElement>(TARGET)?.click();
    };
    node.addEventListener("click", forward);
    return () => {
      node.removeEventListener("click", forward);
    };
  }, [press]);

  const handlers = press ? {} : { onPointerDown, onPointerUp, onPointerCancel };
  const face = (
    <div
      ref={ref}
      className={cn(
        "relative isolate overflow-hidden",
        press && "kit-press-face",
        className,
      )}
      style={
        {
          "--kit-spot-color": spotlightColor,
          "--kit-spot-strength": `${String(Math.round(intensity * 100))}%`,
          "--kit-spot-size": `${String(size)}px`,
          "--kit-spot-on": "0",
          ...style,
        } as CSSProperties
      }
      onPointerMove={press ? undefined : move}
      onPointerLeave={press ? undefined : leave}
      {...handlers}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-(--kit-spot-on) transition-opacity duration-200"
        style={{
          background:
            "radial-gradient(var(--kit-spot-size) circle at var(--kit-spot-x, 50%) var(--kit-spot-y, 50%), color-mix(in srgb, var(--kit-spot-color) var(--kit-spot-strength), transparent), transparent 70%)",
        }}
      />
      {children}
    </div>
  );
  if (!press) return face;
  return (
    <div
      ref={wrapper}
      className="kit-press h-full"
      data-pulse="off"
      onPointerDown={(event) => {
        onPointerDown?.(event);
        tilt.press(event);
      }}
      onPointerMove={move}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        tilt.release(event);
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        tilt.release(event);
      }}
      onPointerLeave={leave}
    >
      {face}
    </div>
  );
}
