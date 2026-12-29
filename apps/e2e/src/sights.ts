// What a person sees of a page at one moment, and what two such moments tell
// about each other: whether something they saw has moved, gone or come again.

/** Where something stands, from the top left of what the page scrolls. */
export interface Standing {
  readonly x: number;
  readonly y: number;
  /** Whether some of it is in the window, where a person sees it. */
  readonly seen: boolean;
}

/** The words on a page, each with every place it stands at. */
export type Words = Readonly<Record<string, readonly Standing[]>>;

/** A card, which is there before what it holds. */
export interface Card extends Standing {
  readonly name: string;
  readonly width: number;
}

export interface Sight {
  readonly words: Words;
  readonly cards: readonly Card[];
}

/** A hair more than the rounding of a line of text. */
const SAME_PLACE_PX = 3;

/** Nobody knows how many lines a sentence will take, so a card under one may end up a line away. */
const A_LINE_PX = 24;

const samePlace = (one: number, other: number) =>
  Math.abs(one - other) <= SAME_PLACE_PX;

const awayFrom = (was: Standing) => (is: Standing) => ({
  x: is.x - was.x,
  y: is.y - was.y,
  by: Math.max(Math.abs(is.x - was.x), Math.abs(is.y - was.y)),
});

function wordsMoved(before: Words, now: Words): string[] {
  return Object.entries(before).flatMap(([what, places]) => {
    // "Confirmed" that becomes "Confirmed by you" in its place has not gone.
    const goingOn = Object.keys(now)
      .filter((other) => other === what || other.startsWith(`${what} `))
      .flatMap((other) => now[other] ?? []);
    return places
      .filter(({ seen }) => seen)
      .flatMap((was) => {
        const [nearest] = goingOn
          .map(awayFrom(was))
          .sort((one, other) => one.by - other.by);
        if (!nearest) return [`${what}: gone`];
        return nearest.by <= SAME_PLACE_PX
          ? []
          : [`${what}: x ${nearest.x.toFixed(1)}, y ${nearest.y.toFixed(1)}`];
      });
  });
}

function cardsMoved(before: readonly Card[], now: readonly Card[]): string[] {
  return before
    .filter(({ seen }) => seen)
    .flatMap((was) => {
      const [nearest] = now
        .filter(
          (is) => samePlace(is.x, was.x) && samePlace(is.width, was.width),
        )
        .map((is) => is.y - was.y)
        .sort((one, other) => Math.abs(one) - Math.abs(other));
      if (nearest === undefined) return [`the card ${was.name}: gone`];
      return Math.abs(nearest) <= A_LINE_PX
        ? []
        : [`the card ${was.name}: y ${nearest.toFixed(1)}`];
    });
}

/** What a person saw on the page before, and that stands somewhere else now or is gone. */
export function movedBetween(before: Sight, now: Sight): string[] {
  return [
    ...wordsMoved(before.words, now.words),
    ...cardsMoved(before.cards, now.cards),
  ];
}

/** The words that a person saw all the time, and that came in slowly all the same, as if they were new. */
export function cameAgain(before: Words, faded: Words): string[] {
  return Object.entries(before)
    .filter(([what, places]) =>
      places.some(
        (was) =>
          was.seen &&
          (faded[what] ?? []).some(
            (is) => awayFrom(was)(is).by <= SAME_PLACE_PX,
          ),
      ),
    )
    .map(([what]) => what);
}
