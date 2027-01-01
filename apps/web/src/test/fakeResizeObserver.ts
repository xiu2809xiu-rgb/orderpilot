/**
 * A ResizeObserver for jsdom, which has none and lays nothing out. By default
 * it is silent, as the stub it replaces was: a component that waits for a
 * width never gets one. A test that needs a width sets `FakeResizeObserver.width`
 * before the component mounts (every observer then reports it at once, as a
 * browser does when it starts to observe), and calls `resize` to report another.
 */
export class FakeResizeObserver {
  /** The width every new observer reports on `observe`; null reports nothing. */
  static width: number | null = null;
  static readonly live = new Set<FakeResizeObserver>();

  /** Reports a new width to every observer that is watching, as after a resize. */
  static resize(width: number): void {
    for (const observer of FakeResizeObserver.live) observer.report(width);
  }

  /** Reports to those that watch this one element, as when nothing else has another size. */
  static resizeOnly(target: Element, width: number): void {
    for (const observer of FakeResizeObserver.live) {
      observer.report(width, [target]);
    }
  }

  /** Back to the silent default; setup runs it after each test. */
  static reset(): void {
    FakeResizeObserver.width = null;
    FakeResizeObserver.live.clear();
  }

  readonly #callback: ResizeObserverCallback;
  #targets = new Set<Element>();

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
  }

  observe(target: Element): void {
    this.#targets.add(target);
    FakeResizeObserver.live.add(this);
    if (FakeResizeObserver.width !== null)
      this.report(FakeResizeObserver.width);
  }

  unobserve(target: Element): void {
    this.#targets.delete(target);
  }

  disconnect(): void {
    this.#targets.clear();
    FakeResizeObserver.live.delete(this);
  }

  report(
    width: number,
    changed: readonly Element[] = [...this.#targets],
  ): void {
    const entries = changed
      .filter((target) => this.#targets.has(target))
      .map(
        (target) =>
          ({
            target,
            contentRect: { width, height: 0 },
          }) as unknown as ResizeObserverEntry,
      );
    if (entries.length > 0) this.#callback(entries, this);
  }
}
