import { inspect } from "node:util";

const REDACTED = "[redacted]";

/**
 * A value that cannot be printed by accident. The text lives in a private
 * field, so spreading it, `Object.keys`, `JSON.stringify`, a template literal,
 * `util.inspect` and a logger's serialiser all show `[redacted]` or nothing.
 * Only `reveal()` returns it, and only the code that must send it calls that.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toJSON(): string {
    return REDACTED;
  }

  toString(): string {
    return REDACTED;
  }

  [inspect.custom](): string {
    return REDACTED;
  }
}
