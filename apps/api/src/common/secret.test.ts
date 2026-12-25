import { inspect } from "node:util";
import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { Secret } from "./secret.js";

const VALUE = "made-up-secret-value-0001";

describe("Secret", () => {
  const secret = new Secret(VALUE);

  it("returns the value only from reveal()", () => {
    expect(secret.reveal()).toBe(VALUE);
  });

  it("shows no value when printed in any common way", () => {
    const shown = [
      JSON.stringify(secret),
      JSON.stringify({ nested: { secret } }),
      String(secret),
      secret.toString(),
      inspect(secret),
      inspect({ secret }, { depth: 5 }),
      JSON.stringify(Object.entries(secret)),
      Object.keys(secret).join(","),
      Object.getOwnPropertyNames(secret).join(","),
    ];
    for (const text of shown) expect(text).not.toContain(VALUE);
    expect(String(secret)).toBe("[redacted]");
  });

  it("shows no value in a logger line", () => {
    let written = "";
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        written += chunk.toString("utf8");
        done();
      },
    });
    pino(stream).info({ secret, config: { secret } }, "held");
    expect(written).toContain("[redacted]");
    expect(written).not.toContain(VALUE);
  });
});
