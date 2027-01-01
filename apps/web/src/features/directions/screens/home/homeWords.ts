/**
 * The word files that Home draws itself with. The router asks for them together
 * with Home's part, so that they take one wait on a slow network and not two.
 */
export const HOME_WORDS = [
  "directions-home",
  "directions-parts",
  "directions-orders",
  "home",
] as const;
