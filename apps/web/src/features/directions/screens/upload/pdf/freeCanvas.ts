/**
 * Gives the pixels of a canvas back. One that nothing holds any more keeps them
 * until the browser collects it, and one page can be 67 MB of them.
 */
export function freeCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}
