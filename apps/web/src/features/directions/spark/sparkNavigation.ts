import { createContext, useContext } from "react";

/**
 * What the panel does when a link inside an answer is followed. The page
 * moves; the panel decides whether it must step aside (a phone, where it
 * covers the page) or come out of its maximised state. Outside the panel
 * there is nothing to do.
 */
const SparkNavigation = createContext<() => void>(() => undefined);

export const SparkNavigationProvider = SparkNavigation.Provider;

export function useSparkNavigated(): () => void {
  return useContext(SparkNavigation);
}
