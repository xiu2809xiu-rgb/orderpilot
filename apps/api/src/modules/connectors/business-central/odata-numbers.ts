/**
 * A vendor or item number is letters, digits and hyphens, up to 20 characters:
 * nothing that can change a filter. One that is not has no match and no request
 * is made for it. Plain character tests, never a pattern built from text.
 */
export function isPlainNumber(value: string): boolean {
  if (value.length < 1 || value.length > 20) return false;
  for (const ch of value) {
    const ok =
      (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "-";
    if (!ok) return false;
  }
  return true;
}
