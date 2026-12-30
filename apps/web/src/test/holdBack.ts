import { http } from "msw";
import { held } from "./held";
import { server } from "./server";

/**
 * Holds back what is read at one address until the function it gives is
 * called, so that a test can look at the wait. Call it after the stand-in it
 * holds back, because the newest is asked first, and before the part is drawn.
 */
export function holdBack(path: string): () => void {
  const { promise, release } = held();
  server.use(
    // It answers nothing itself, so the stand-in behind it is asked next.
    http.get(path, async () => {
      await promise;
    }),
  );
  return release;
}
