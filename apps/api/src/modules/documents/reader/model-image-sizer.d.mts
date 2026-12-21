export interface ImageTier {
  readonly name: "high" | "standard";
  readonly maxEdge: number;
  readonly maxTokens: number;
}

export const HIGH_RESOLUTION_TIER: ImageTier;
export const STANDARD_TIER: ImageTier;
export function tierOf(modelId: string): ImageTier;
export function visualTokensOf(width: number, height: number): number;

export class ModelImageSizer {
  readonly maxEdge: number;
  readonly maxTokens: number;
  constructor(tier: ImageTier, longEdge?: number);
  fits(width: number, height: number): boolean;
  sizeOf(width: number, height: number): { width: number; height: number };
}
