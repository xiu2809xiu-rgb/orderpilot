import { ROLES, type Role } from "@orderpilot/shared";
import type { Translate } from "@/lib/translate";

/**
 * Whose job a page of the guide is, for a person whose job it is not. A list of
 * every role but one's own says less than "every role but yours".
 */
export function rolesInWords(
  t: Translate,
  roles: readonly Role[],
  language: string,
): string {
  if (roles.length === ROLES.length - 1) return t("settings:help.everyOther");
  return new Intl.ListFormat(language, { type: "conjunction" }).format(
    roles.map((role) => t(`common:roles.${role}`)),
  );
}
