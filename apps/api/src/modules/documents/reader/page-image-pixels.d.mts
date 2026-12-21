export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Pixels extends Size {
  readonly pixels: Uint8Array;
}

export function pngHeaderSize(bytes: Uint8Array): Size | null;
export function jpegHeaderSize(bytes: Uint8Array): Size | null;
export function jpegOrientation(bytes: Uint8Array): number;
export function orient(
  pixels: Uint8Array,
  width: number,
  height: number,
  orientation: number,
): Pixels;
export function flatten(pixels: Uint8Array): Uint8Array;
export function scaleDown(
  pixels: Uint8Array,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
): Pixels;
