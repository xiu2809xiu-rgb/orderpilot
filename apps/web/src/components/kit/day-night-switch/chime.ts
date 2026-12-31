/** Two notes each, in hertz: up a fifth for the day, down a fifth for the night. */
export const DAY_NOTES = [523.25, 783.99] as const;
export const NIGHT_NOTES = [587.33, 392] as const;

/** In seconds. The second note comes while the first still sounds. */
const APART = 0.075;
const RISE = 0.012;
const LENGTH = 0.18;
/** Soft: about a twentieth of full volume. */
const LOUDEST = 0.045;

/** One soft note, a plain sine that rises quickly and fades away. */
function note(
  context: AudioContext,
  frequency: number,
  after: number,
): OscillatorNode {
  const from = context.currentTime + after;
  const to = from + LENGTH;
  const loudness = new GainNode(context, { gain: 0 });
  loudness.gain.setValueAtTime(0, from);
  loudness.gain.linearRampToValueAtTime(LOUDEST, from + RISE);
  loudness.gain.linearRampToValueAtTime(0, to);
  loudness.connect(context.destination);
  const voice = new OscillatorNode(context, { frequency });
  voice.connect(loudness);
  voice.start(from);
  voice.stop(to);
  return voice;
}

/**
 * The switch's two notes. The sound device is held only while they sound, and
 * a browser that has none, or refuses it, leaves the switch as it is: silent.
 */
export class Chime {
  #context: AudioContext | null = null;

  play(day: boolean): void {
    this.stop();
    try {
      const context = new AudioContext();
      this.#context = context;
      const [first, second] = day ? DAY_NOTES : NIGHT_NOTES;
      note(context, first, 0);
      note(context, second, APART).addEventListener("ended", () => {
        // A newer chime has a device of its own.
        if (this.#context === context) this.stop();
      });
      context.resume().catch(() => undefined);
    } catch {
      this.stop();
    }
  }

  stop(): void {
    this.#context?.close().catch(() => undefined);
    this.#context = null;
  }
}
