/** A press turns into a drag once it has moved this many pixels sideways. */
export const DRAG_AFTER = 4;
/** Let go at this speed, in pixels a millisecond, the knob is thrown to that side. */
export const THROW = 0.5;
/** The speed counts over this long before the release, so a finger that rested throws nothing. */
export const THROW_WITHIN_MS = 80;
/** The knob's way from end to end, as a share of the switch's width. */
export const WAY = 33 / 69;
/** How far the knob gives when it is pulled past an end, as a share of its way. */
export const GIVE = 0.05;

interface Point {
  readonly x: number;
  readonly at: number;
}

interface Press extends Point {
  /** Where the knob stood: 1 by day, 0 by night, between them while it moves. */
  readonly day: number;
  /** The switch's width on the screen, in pixels. */
  readonly width: number;
}

/** Past an end the knob gives less and less, and stops at GIVE. */
function withGive(day: number): number {
  const give = (past: number) => GIVE * (1 - Math.exp(-past / GIVE));
  if (day > 1) return 1 + give(day - 1);
  if (day < 0) return -give(-day);
  return day;
}

/**
 * One press on the switch, from the pointer going down to its release. It knows
 * no screen: it gets positions and moments, and says where the knob is and on
 * which side it comes to rest.
 */
export class KnobDrag {
  readonly #press: Press;
  readonly #way: number;
  /** Where the press came loose and became a drag. Until then it is a press. */
  #looseAt: number | null = null;
  #last: Point;
  #recent: readonly Point[];

  constructor(press: Press) {
    this.#press = press;
    this.#way = Math.max(press.width * WAY, 1);
    this.#last = press;
    this.#recent = [press];
  }

  /** Where the knob is now, or null while this is still only a press. */
  moveTo(x: number, at: number): number | null {
    this.#last = { x, at };
    this.#recent = [
      ...this.#recent.filter((point) => at - point.at <= THROW_WITHIN_MS),
      this.#last,
    ];
    const moved = x - this.#press.x;
    if (this.#looseAt === null) {
      if (Math.abs(moved) <= DRAG_AFTER) return null;
      // From here, not from the press: the knob starts where it stands.
      this.#looseAt = this.#press.x + Math.sign(moved) * DRAG_AFTER;
    }
    return withGive(this.#dayFrom(this.#looseAt));
  }

  /** True for day and false for night, or null when nothing was dragged. */
  release(): boolean | null {
    if (this.#looseAt === null) return null;
    const speed = this.#speed();
    if (Math.abs(speed) >= THROW) return speed > 0;
    return this.#dayFrom(this.#looseAt) >= 0.5;
  }

  #dayFrom(looseAt: number): number {
    return this.#press.day + (this.#last.x - looseAt) / this.#way;
  }

  /** Pixels a millisecond, to the right above 0. */
  #speed(): number {
    const first = this.#recent[0] ?? this.#last;
    const took = this.#last.at - first.at;
    return took > 0 ? (this.#last.x - first.x) / took : 0;
  }
}
