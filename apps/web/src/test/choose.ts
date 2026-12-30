import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** A person with a mouse: the one a test set up, or `userEvent` itself. */
type Mouse = Pick<UserEvent, "click">;

/**
 * Chooses a row of one of our menus as a person does: open the field, press the
 * row. While the list is open the rest of the page is hidden from a query by
 * role, so `field` is an element and not a query.
 */
export async function choose(
  user: Mouse,
  field: HTMLElement,
  row: string | RegExp,
) {
  await user.click(field);
  await user.click(await screen.findByRole("option", { name: row }));
}

/** The rows of the open menu, from the top. */
export async function rowsOf(user: Mouse, field: HTMLElement) {
  await user.click(field);
  await screen.findByRole("listbox");
  return screen.getAllByRole("option").map((option) => option.textContent);
}
