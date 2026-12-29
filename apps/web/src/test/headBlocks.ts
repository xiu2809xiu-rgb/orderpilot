/** The grey blocks in the head of the page: what it still waits for. */
export function headBlocks(): Element[] {
  return [...document.querySelectorAll('.dx-page-head [data-slot="skeleton"]')];
}
