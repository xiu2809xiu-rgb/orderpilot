import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { Chime, DAY_NOTES, NIGHT_NOTES } from "./chime";

/** A sound device that sounds nowhere, and knows whether it is still held. */
class Device {
  readonly currentTime = 5;
  readonly destination = {};
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => Promise.resolve());

  constructor() {
    devices.push(this);
  }
}

/** One note as it was asked for. `end` plays its end to whoever listens. */
class Voice {
  readonly frequency: number;
  from = 0;
  to = 0;
  end = () => undefined;
  connect = vi.fn();

  constructor(_device: Device, { frequency }: { frequency: number }) {
    this.frequency = frequency;
    voices.push(this);
  }

  start(at: number) {
    this.from = at;
  }

  stop(at: number) {
    this.to = at;
  }

  addEventListener(kind: string, listener: () => void) {
    if (kind !== "ended") throw new Error(`Nobody sends ${kind}`);
    this.end = () => {
      listener();
      return undefined;
    };
  }
}

/** How loud one note is, from step to step: each a value and its moment. */
class Loudness {
  readonly steps: [value: number, at: number][] = [];
  readonly gain = {
    setValueAtTime: (value: number, at: number) => {
      this.steps.push([value, at]);
    },
    linearRampToValueAtTime: (value: number, at: number) => {
      this.steps.push([value, at]);
    },
  };
  connect = vi.fn();

  constructor() {
    loudness.push(this);
  }
}

const devices: Device[] = [];
const voices: Voice[] = [];
const loudness: Loudness[] = [];

beforeEach(() => {
  devices.length = 0;
  voices.length = 0;
  loudness.length = 0;
  vi.stubGlobal("AudioContext", Device);
  vi.stubGlobal("OscillatorNode", Voice);
  vi.stubGlobal("GainNode", Loudness);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Chime", () => {
  it("goes up for the day and down for the night", () => {
    expect(DAY_NOTES[1]).toBeGreaterThan(DAY_NOTES[0]);
    expect(NIGHT_NOTES[1]).toBeLessThan(NIGHT_NOTES[0]);
  });

  it.each([
    ["the day", true, DAY_NOTES],
    ["the night", false, NIGHT_NOTES],
  ])(
    "plays two notes for %s, the second while the first still sounds",
    (_side, day, notes) => {
      new Chime().play(day);
      expect(voices.map((voice) => voice.frequency)).toEqual([...notes]);
      const [first, second] = voices;
      expect(must(first).from).toBe(5);
      expect(must(second).from).toBeGreaterThan(must(first).from);
      expect(must(second).from).toBeLessThan(must(first).to);
      expect(must(second).to).toBeLessThan(5.3);
    },
  );

  it("lets each note rise out of silence, stay soft and end in silence", () => {
    new Chime().play(true);
    expect(loudness).toHaveLength(2);
    loudness.forEach(({ steps }, i) => {
      const { from, to } = must(voices[i]);
      expect(steps).toHaveLength(3);
      const [loudest, risen] = must(steps[1]);
      expect(steps).toEqual([
        [0, from],
        [loudest, risen],
        [0, to],
      ]);
      expect(loudest).toBeGreaterThan(0);
      expect(loudest).toBeLessThanOrEqual(0.05);
      expect(risen).toBeGreaterThan(from);
      expect(risen).toBeLessThan(from + 0.05);
    });
  });

  it("sends each note through its own loudness to the speaker", () => {
    new Chime().play(true);
    const { destination } = must(devices[0]);
    voices.forEach((voice, i) => {
      const own = must(loudness[i]);
      expect(voice.connect.mock.calls).toEqual([[own]]);
      expect(own.connect.mock.calls).toEqual([[destination]]);
    });
  });

  it("wakes a device that starts asleep, and gives it back when the last note has ended", () => {
    new Chime().play(true);
    const device = must(devices[0]);
    expect(device.resume).toHaveBeenCalledOnce();
    must(voices[0]).end();
    expect(device.close).not.toHaveBeenCalled();
    must(voices[1]).end();
    expect(device.close).toHaveBeenCalledOnce();
  });

  it("ends the last chime when a new one begins, and the old one's end does not stop the new", () => {
    const chime = new Chime();
    chime.play(true);
    chime.play(false);
    const [older, newer] = devices;
    expect(must(older).close).toHaveBeenCalledOnce();
    must(voices[1]).end();
    expect(must(newer).close).not.toHaveBeenCalled();
  });

  it("stops in the middle, once, and may be stopped when nothing sounds", () => {
    const chime = new Chime();
    chime.stop();
    chime.play(true);
    chime.stop();
    chime.stop();
    expect(must(devices[0]).close).toHaveBeenCalledOnce();
  });

  it("stays silent, and breaks nothing, where the browser has no sound", () => {
    vi.stubGlobal("AudioContext", undefined);
    const chime = new Chime();
    expect(() => {
      chime.play(true);
      chime.stop();
    }).not.toThrow();
  });

  it("gives the device back when it refuses a note", () => {
    vi.stubGlobal("OscillatorNode", undefined);
    const chime = new Chime();
    expect(() => {
      chime.play(true);
    }).not.toThrow();
    expect(must(devices[0]).close).toHaveBeenCalledOnce();
  });

  it("does not mind a device that will not wake or close", async () => {
    const refuse = vi.fn(() => Promise.reject(new Error("refused")));
    vi.stubGlobal(
      "AudioContext",
      class extends Device {
        override resume = refuse;
        override close = refuse;
      },
    );
    const chime = new Chime();
    chime.play(true);
    chime.stop();
    // A rejection that nobody caught would fail the run.
    await Promise.resolve();
    expect(refuse).toHaveBeenCalledTimes(2);
  });
});
