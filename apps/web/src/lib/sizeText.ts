/** "13 B", "84 KB" or "2.4 MB" from a size in bytes, in the words of the caller's namespace, which must hold files.bytes, files.size and files.sizeMb. */
export function sizeText(
  t: (key: string, options?: Record<string, unknown>) => string,
  bytes: number,
): string {
  // 1,048,000 bytes would round up to "1024 KB", so MB starts a little early.
  if (bytes >= 1023.5 * 1024)
    return t("files.sizeMb", { size: (bytes / (1024 * 1024)).toFixed(1) });
  if (bytes < 1024) return t("files.bytes", { size: bytes });
  return t("files.size", { size: Math.round(bytes / 1024) });
}
