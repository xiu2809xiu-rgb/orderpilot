import { NestApplicationContextOptions } from "@nestjs/common/interfaces/nest-application-context-options.interface.js";
import { describe, expect, it } from "vitest";
import { nestOptions } from "./nest-options.js";

describe("nestOptions", () => {
  it("passes every field it is given through, on an instance of Nest's options class", () => {
    const options = nestOptions({
      logger: false,
      abortOnError: false,
      bufferLogs: true,
      preview: true,
    });
    expect(options).toBeInstanceOf(NestApplicationContextOptions);
    expect(options).toMatchObject({
      logger: false,
      abortOnError: false,
      bufferLogs: true,
      preview: true,
    });
  });

  it("leaves a field it is not given undefined, which Nest reads as not given", () => {
    const options = nestOptions({ logger: false });
    expect(options.logger).toBe(false);
    expect(options.abortOnError).toBeUndefined();
    expect(options.preview).toBeUndefined();
  });
});
