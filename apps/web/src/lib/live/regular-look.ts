import { whenHere } from "@/lib/presence";

/** How often to look for changes while the server cannot tell of them. */
export const LOOK_MS = 30_000;

/**
 * Looks for changes at regular times, for as long as the server cannot tell of
 * them: before the stream of live updates opens, and after it has ended. A look
 * that falls due while nobody is at the tab comes as soon as they are back.
 */
export class RegularLook {
  readonly #look: () => void;
  /** Set from the start until the stop, also while it waits for somebody. */
  #timer: ReturnType<typeof setTimeout> | undefined;
  #callOff: () => void = () => undefined;

  constructor(look: () => void) {
    this.#look = look;
  }

  /** The first look comes after the wait, because a page asks for everything when it opens. */
  start(): void {
    if (this.#timer === undefined) this.#wait();
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#callOff();
  }

  #wait(): void {
    this.#timer = setTimeout(() => {
      this.#callOff = whenHere(() => {
        this.#wait();
        this.#look();
      });
    }, LOOK_MS);
  }
}
