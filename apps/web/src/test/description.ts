import { expect } from "vitest";

// jest-dom 8 types the argument as string | RegExp | HTMLElement, and
// expect.stringContaining returns any, which the lint rejects. At run time the
// matcher compares with this.equals, so the asymmetric matcher still applies.
export function stringContaining(text: string): string {
  return expect.stringContaining(text) as string;
}
