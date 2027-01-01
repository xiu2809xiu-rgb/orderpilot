/**
 * The page's button with these words, when the one that was pressed is gone:
 * a bar that is drawn anew has its buttons anew, and focus belongs on the
 * successor of the one that was left.
 */
export function buttonNamed(name: string): HTMLElement | null {
  const buttons = document.querySelectorAll<HTMLElement>("button");
  return (
    [...buttons].find((button) => button.textContent.trim() === name) ?? null
  );
}
