import {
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

/**
 * What the browser says about recognising this language on the computer.
 * "unavailable" where it has no such function (a fact that stays true), and
 * null where the check itself failed (a fact that may not, so no one keeps it).
 */
export async function askAvailability(
  recogniser: SpeechRecognitionConstructor,
  tag: string,
): Promise<Availability | null> {
  if (recogniser.available === undefined) return "unavailable";
  try {
    return availabilityOf(
      await recogniser.available({ langs: [tag], processLocally: true }),
    );
  } catch {
    return null;
  }
}

/** Whether this browser can recognise the language on the computer. A failing check says "unavailable". */
export async function deviceAvailability(
  recogniser: SpeechRecognitionConstructor,
  tag: string,
): Promise<Availability> {
  return (await askAvailability(recogniser, tag)) ?? "unavailable";
}

/**
 * Downloads the speech files of one language and checks they are there. It
 * must be called straight from the person's click. False when the browser
 * cannot, refuses, or takes more than INSTALL_MS. What `install()` resolves
 * with differs between browsers, so it is not read: the answer of
 * `available()` afterwards is the proof.
 */
export async function installDevicePack(
  recogniser: SpeechRecognitionConstructor,
  tag: string,
): Promise<boolean> {
  if (recogniser.install === undefined) return false;
  const options = { langs: [tag], processLocally: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      resolve("timeout");
    }, INSTALL_MS);
  });
  try {
    const outcome = await Promise.race([recogniser.install(options), gaveUp]);
    if (outcome === "timeout") return false;
    return (await deviceAvailability(recogniser, tag)) === "available";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
