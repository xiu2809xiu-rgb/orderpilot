import type { Role } from "@orderpilot/shared";
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.js";

/** How long a page may take to show a name of the guide. */
const WITHIN = { timeout: 8_000 };

interface Look {
  /** The part of the page to look in. All of it when left out. */
  readonly inside?: Locator;
  /** The guide gives only the beginning, such as "Hold to send issue", whose number is each order's own. */
  readonly begins?: boolean;
}

/**
 * Follows a page of the help guide word for word, as a person would, and keeps
 * every name of it that was met. A name is found by what a person reads on the
 * screen, never by an id or an address.
 */
export class HelpWalker {
  readonly #met = new Set<string>();
  readonly #made = new Map<string, string>();

  constructor(readonly page: Page) {}

  /** The names met since the last call, which empties the list. */
  takeMet(): ReadonlySet<string> {
    const met = new Set(this.#met);
    this.#met.clear();
    return met;
  }

  /**
   * What shows this name: as words, as the label of a field, or as the words in
   * an empty one. A quoted text selector compares each run of words by itself, so
   * a button is found by its name although a key stands beside it, and a label
   * although a star does.
   */
  named(name: string, { inside, begins = false }: Look = {}): Locator {
    const part = inside ?? this.page;
    const exact = !begins;
    const words = begins
      ? part.getByText(name)
      : part.locator(`text=${JSON.stringify(name)}`);
    return words
      .or(part.getByLabel(name, { exact }))
      .or(part.getByPlaceholder(name, { exact }))
      .filter({ visible: true })
      .first();
  }

  async see(...names: string[]): Promise<void> {
    for (const name of names) await this.seeIn({}, name);
  }

  async seeIn(look: Look, ...names: string[]): Promise<void> {
    for (const name of names) {
      await expect(this.named(name, look), `"${name}" shows`).toBeVisible(
        WITHIN,
      );
      this.#met.add(name);
    }
  }

  async press(name: string, look: Look = {}): Promise<void> {
    await this.seeIn(look, name);
    await this.named(name, look).click(WITHIN);
  }

  /** Opens a page from the side menu, and goes on when it is the one that is open. */
  async menu(name: string): Promise<void> {
    const inside = this.page.getByRole("navigation", {
      name: "Main navigation",
    });
    await this.press(name, { inside });
    const open = inside.locator('[aria-current="page"]');
    await expect(
      this.named(name, { inside: open }),
      `"${name}" opens`,
    ).toBeVisible(WITHIN);
  }

  /** Opens Settings with the gear beside the person's name, then one of its sections. */
  async settings(section: string): Promise<void> {
    await this.page
      .getByRole("link", { name: /^Settings/ })
      .first()
      .click(WITHIN);
    this.#met.add("Settings");
    const inside = this.page.getByRole("navigation", {
      name: "Settings sections",
    });
    await this.press(section, { inside });
  }

  /** Opens a tab, whose own name can go on with a count. */
  tab(name: string): Promise<void> {
    return this.press(name, { inside: this.page.getByRole("tab") });
  }

  /** Opens the page of an order, which the guide says to do from Orders. */
  async order(orderNo: string): Promise<void> {
    await this.menu("Orders");
    await this.page.goto(`/orders/${orderNo}`);
    await expect(
      this.page.getByRole("heading", { level: 1 }).filter({ hasText: orderNo }),
    ).toBeVisible(WITHIN);
  }

  /** The dialog that is open. */
  get dialog(): Locator {
    return this.page.getByRole("dialog").last();
  }

  /** The row of a list that says this. The strip of open records is a list too. */
  row(words: string): Locator {
    return this.page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ hasText: words })
      .first();
  }

  /**
   * Something a walk needs, such as an order: its number or its address. Made
   * once, so that the walks after it go on with the same one.
   */
  async made(what: string, make: () => Promise<string>): Promise<string> {
    const known = this.#made.get(what);
    if (known !== undefined) return known;
    const fresh = await make();
    this.#made.set(what, fresh);
    return fresh;
  }
}

/** How one page of the guide is followed in the app. */
export interface HelpWalk {
  /** The role that follows it, one of those the page is for. */
  readonly as: Role;
  /** What the person does. Left out for a page that names nothing on the screen. */
  readonly go?: (walker: HelpWalker) => Promise<void>;
  /**
   * Names that take more than a look, such as the button that lets somebody in
   * again: the file, from the root, of the test that shows each.
   */
  readonly elsewhere?: Readonly<Record<string, readonly string[]>>;
}
