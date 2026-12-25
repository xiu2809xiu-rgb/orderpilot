import type { MaskedField } from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";

/**
 * An expected or found value as the server sent it: the value in mono, or
 * the mask with its reason where the server hid it for the person's role
 * (#291). The server sends no figure for a hidden value, so there is none in
 * the page to read.
 */
export function ExceptionValue({ field }: { field: MaskedField }) {
  if (field.masked || field.value === null) {
    return <MaskedValue masked reason={field.reason ?? "role"} />;
  }
  return <span className="font-mono">{field.value}</span>;
}
