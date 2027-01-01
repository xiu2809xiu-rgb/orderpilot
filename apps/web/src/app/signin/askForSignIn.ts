import i18n, { i18nReady } from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { queryClient } from "@/lib/query";
import { authOptionsQuery } from "./useAuthOptions";

/**
 * What the sign-in page waits for before anybody can use it: its words, and
 * which ways in the server offers. Asked for together with the page's part, so
 * that they take one wait on a slow network and not two. Whoever is signed in
 * is on the way to another page and needs neither.
 */
export function askForSignIn(): void {
  if (apiClient.hasSession()) return;
  void i18nReady.then(() => i18n.loadNamespaces("signin"));
  // The page shares this question, and asks again if it has failed by then.
  queryClient.query(authOptionsQuery).catch(() => undefined);
}
