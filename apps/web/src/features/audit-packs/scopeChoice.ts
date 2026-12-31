import type { AuditPackScope, AuditPackScopeKind } from "@orderpilot/shared";
import type { LookupValue } from "@/components/form";

/** What the dialog's fields hold. Each kind keeps its own choice while another one is in view. */
export interface ScopeChoice {
  kind: AuditPackScopeKind;
  month: string;
  customer: LookupValue | null;
  vendor: LookupValue | null;
  order: LookupValue | null;
}

export const NOTHING_CHOSEN: ScopeChoice = {
  kind: "month",
  month: "",
  customer: null,
  vendor: null,
  order: null,
};

/** What the pack is about, or null until it is chosen. */
export function scopeOf(choice: ScopeChoice): AuditPackScope | null {
  const { kind } = choice;
  const value = kind === "month" ? choice.month : choice[kind]?.number;
  return value ? { kind, value } : null;
}
