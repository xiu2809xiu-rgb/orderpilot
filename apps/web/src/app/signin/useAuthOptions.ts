import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchAuthOptions } from "@/lib/api/auth";

/**
 * What the API says about sign-in, such as whether demo mode is on. One query
 * key, so the form, the promise side and `askForSignIn` share a single request.
 */
export const authOptionsQuery = queryOptions({
  queryKey: ["auth", "options"],
  queryFn: fetchAuthOptions,
  staleTime: 5 * 60_000,
  retry: false,
});

export function useAuthOptions() {
  return useQuery(authOptionsQuery);
}
