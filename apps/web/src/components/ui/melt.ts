import { prefersReducedMotion } from "@/components/kit/env";
import "./melt.css";

/** A block that stood for less than this was hardly drawn: a fade would only flicker. */
const SEEN_MS = 50;

/** `--motion-slow` and `--ease-out` (styles/tokens.css), which a script cannot name. */
const MOTION = {
  duration: 250,
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
} as const;

/** The page, or the dialog, that a block stands in. The frame around the page never changes. */
const ROOM = '[role="dialog"], main > *';

/** What lies under a block, or is only for a screen reader: nobody saw it. */
const UNSEEN = '[data-slot="skeleton"], .dx-bone, .sr-only';

/** What the box of a block, or of a frame around it, is drawn with. */
const DRAWN = [
  "backgroundColor",
  "backgroundImage",
  "borderColor",
  "borderRadius",
  "borderStyle",
  "borderWidth",
  "boxShadow",
] as const;

interface Part {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One element of a placeholder, or around one, as a person saw it. */
interface Seen {
  element: Element;
  /** The one that holds it. */
  holder: Seen | null;
  children: ReadonlySet<Element>;
  box: Part;
  /** What it lets through of what it holds. */
  opening: Part;
  /** How strongly it is drawn, from 0 to 1, with all that is around it. */
  strength: number;
  drawn: Pick<CSSStyleDeclaration, (typeof DRAWN)[number]>;
  display: string;
}

const both = (a: Part, b: Part): Part => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

/** Notes an element and all that is around it. */
function note(element: Element, noted: Map<Element, Seen>): Seen {
  const known = noted.get(element);
  if (known) return known;
  const { parentElement } = element;
  const holder = parentElement && note(parentElement, noted);
  const style = getComputedStyle(element);
  const outer = holder?.opening ?? {
    left: 0,
    top: 0,
    right: window.innerWidth,
    bottom: window.innerHeight,
  };
  const box = both(outer, element.getBoundingClientRect());
  const cuts = style.overflowX !== "visible" || style.overflowY !== "visible";
  const seen = {
    element,
    holder,
    children: new Set(element.children),
    box,
    opening: cuts ? box : outer,
    strength: (holder?.strength ?? 1) * Number(style.opacity),
    drawn: Object.fromEntries(
      DRAWN.map((name) => [name, style[name]]),
    ) as Seen["drawn"],
    display: style.display,
  };
  noted.set(element, seen);
  return seen;
}

/** Whether a person saw the box itself. The lines of a table go on in the rows that come. */
function wasDrawn({ box, strength, drawn, display }: Seen): boolean {
  if (box.right - box.left < 1 || box.bottom - box.top < 1) return false;
  if (strength === 0 || display.startsWith("table")) return false;
  return (
    drawn.backgroundColor !== "rgba(0, 0, 0, 0)" ||
    drawn.backgroundImage !== "none" ||
    drawn.borderWidth !== "0px"
  );
}

/** A still picture of a box: no words, and nothing to press. */
function pictureOf({ box, strength, drawn }: Seen, from: DOMRect) {
  const picture = document.createElement("i");
  Object.assign(picture.style, drawn, {
    left: `${String(box.left - from.left)}px`,
    top: `${String(box.top - from.top)}px`,
    width: `${String(box.right - box.left)}px`,
    height: `${String(box.bottom - box.top)}px`,
    opacity: String(strength),
  });
  return picture;
}

/** An element by what it is and all that it says. */
const saying = ({ tagName, textContent }: Element) =>
  `${tagName} ${textContent}`;

/** What a person could read in an element: as a whole, and in each of its parts. */
const wordsIn = (element: Element) =>
  [element, ...element.querySelectorAll("*")]
    .filter(
      (part) =>
        part.textContent &&
        !part.closest(UNSEEN) &&
        !part.querySelector(UNSEEN),
    )
    .map(saying);

/**
 * Lays pictures of what has gone over the room, and lets them melt away. A
 * frame whose words are there again stands there again itself, and a picture
 * of it would only cover them.
 */
function meltIn(
  room: Element,
  gone: ReadonlySet<Seen>,
  again: ReadonlySet<string>,
): void {
  const boxes = [...gone].filter(
    (box) =>
      wasDrawn(box) && !wordsIn(box.element).some((words) => again.has(words)),
  );
  if (boxes.length === 0) return;
  const layer = document.createElement("div");
  layer.className = "dx-melting";
  layer.setAttribute("aria-hidden", "true");
  room.append(layer);
  const from = layer.getBoundingClientRect();
  layer.append(...boxes.map((box) => pictureOf(box, from)));
  layer
    .animate([{ opacity: 1 }, { opacity: 0 }], { ...MOTION, fill: "forwards" })
    .addEventListener("finish", () => {
      layer.remove();
    });
}

/** What came in the place of something that has gone from inside an element. */
function newIn({ element, children }: Seen): Element[] {
  const now = [...element.children].filter(
    (child) => !child.matches(".dx-melting"),
  );
  // Only words came, which cannot fade by themselves: their place does.
  if (now.length === 0 && element.textContent) return [element];
  return now.filter((child) => !children.has(child));
}

/**
 * The parts of something that came which are new. A title that is drawn again
 * in the same words has not gone, so it does not fade: it is noted in `again`.
 */
function newPartsOf(
  fresh: Element,
  said: ReadonlySet<string>,
  again: Set<string>,
): Element[] {
  const words = saying(fresh);
  if (said.has(words)) {
    again.add(words);
    return [];
  }
  const repeats = [...fresh.querySelectorAll("*")].some((part) =>
    said.has(saying(part)),
  );
  return repeats
    ? [...fresh.children].flatMap((part) => newPartsOf(part, said, again))
    : [fresh];
}

/** Whether what goes in this step of React has been noted already. */
let noting = false;

/**
 * Lets the blocks of a placeholder that go in this step melt away, while what
 * comes in their place fades in under them. Called for each block that goes.
 * React takes them out one by one, and those that are left move up, so the
 * first call notes them all. Only when the step is over is it known which have
 * gone, and what stands in their place.
 *
 * Nothing moves, and nothing waits for it: the words can be read and pressed
 * from the first moment.
 */
export function meltWhatGoes(standing: ReadonlyMap<HTMLElement, number>): void {
  // The test runner has no animations: the words are there at once.
  if (noting || !("animate" in document.body)) return;
  if (prefersReducedMotion() || document.hidden) return;
  const now = performance.now();
  const noted = new Map<Element, Seen>();
  const rooms = new Map<Seen, Element>();
  for (const [block, since] of standing) {
    const room = block.closest(ROOM);
    if (!room || now - since < SEEN_MS) continue;
    // A page's own placeholder is not shown for its first moments (shell.css),
    // and some blocks lie below the window: what comes there just stands there.
    const seen = note(block, noted);
    if (wasDrawn(seen)) rooms.set(seen, room);
  }
  if (rooms.size === 0) return;
  noting = true;
  queueMicrotask(() => {
    noting = false;
    const gone = new Map<Element, Set<Seen>>();
    const places = new Set<Seen>();
    for (const [block, room] of rooms) {
      // A page or a dialog that has gone itself leaves nothing to melt into.
      if (block.element.isConnected || !room.isConnected) continue;
      // The block and the boxes that went with it, the outer first.
      const line: Seen[] = [];
      let at: Seen | null = block;
      while (at && !at.element.isConnected) {
        line.unshift(at);
        at = at.holder;
      }
      if (at) places.add(at);
      gone.set(room, new Set([...(gone.get(room) ?? []), ...line]));
    }
    const again = new Set<string>();
    const fading = [...places].flatMap((place) => {
      const left = [...place.children].filter((child) => !child.isConnected);
      const said = new Set(left.flatMap(wordsIn));
      return newIn(place).flatMap((fresh) => newPartsOf(fresh, said, again));
    });
    for (const [room, boxes] of gone) meltIn(room, boxes, again);
    for (const part of fading) {
      part.animate([{ opacity: 0.1, offset: 0 }], MOTION);
    }
  });
}
