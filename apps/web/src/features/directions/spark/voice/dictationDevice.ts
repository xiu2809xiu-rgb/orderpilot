import {
  DICTATION_LANG,
  availabilityOf,
  type Availability,
  type SpeechRecognitionConstructor,
} from "./speech";

/** Ten seconds is long for a pack that is already there, short for one that is not: thirty is the limit asked. */
export const INSTALL_MS = 30_000;

/** What the browser says about the microphone for this site, or "unknown" where it cannot say. */
export async function microphonePermission(): Promise<
  "granted" | "denied" | "prompt" | "unknown"
> {
  try {
    const status = await navigator.permissions.query({
      name: "microphone",
    });
    return status.state;
  } catch {
    // Not every browser knows the name, and some have no permissions API.
    return "unknown";
  }
}

/** Whether this browser can recognise English on the computer. A missing or failing check says "unavailable". */
export async function deviceAvailability(
  recogniser: SpeechRecognitionConstructor,
): Promise<Availability> {
  if (recogniser.available === undefined) return "unavailable";
  try {
    return availabilityOf(
      await recogniser.available({
        langs: [DICTATION_LANG],
        processLocally: true,
      }),
    );
  } catch {
    return "unavailable";
  }
}

/**
 * Downloads the English speech files and checks they are there. It must be
 * called straight from the person's click. False when the browser cannot,
 * refuses, or takes more than INSTALL_MS.
 */
export async function installDevicePack(
  recogniser: SpeechRecognitionConstructor,
): Promise<boolean> {
  if (recogniser.install === undefined) return false;
  const options = { langs: [DICTATION_LANG], processLocally: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      resolve("timeout");
    }, INSTALL_MS);
  });
  try {
    const outcome = await Promise.race([recogniser.install(options), gaveUp]);
    if (outcome === "timeout") return false;
    return (await deviceAvailability(recogniser)) === "available";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
