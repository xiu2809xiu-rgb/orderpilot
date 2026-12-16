export interface PageImageCaps {
  readonly maxEdge: number;
  readonly maxTokens: number;
  readonly longEdge: number;
  readonly maxMegapixels: number;
  readonly maxBytes: number;
}

export function readPageImage(
  kind: "png" | "jpeg",
  bytes: Uint8Array,
  caps: PageImageCaps,
): unknown;
