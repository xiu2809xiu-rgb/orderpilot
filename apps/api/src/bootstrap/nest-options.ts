import { NestApplicationContextOptions } from "@nestjs/common/interfaces/nest-application-context-options.interface.js";
import type { NestApplicationOptions } from "@nestjs/common";

/**
 * The fields this app sets. A `Pick` is a plain object type: the interface
 * itself extends the class, so a literal typed as it would be refused again.
 */
export type NestOptionFields = Pick<
  NestApplicationOptions,
  "logger" | "abortOnError" | "bufferLogs" | "preview"
>;

/**
 * Nest 12.6 types the options of `NestFactory` as a class, and the lint rule
 * `no-unsafe-class-instance-assignment` refuses a plain literal where a class
 * is expected. The class is not exported from the package root, only from this
 * file path. Its fields have no initialiser, so a new instance holds each one
 * as `undefined`, and Nest reads every option as `options.x` or
 * `options.x ?? default`, never with `in`, `Object.keys` or `hasOwnProperty`:
 * an undefined field behaves exactly like one that was not given.
 */
export function nestOptions(fields: NestOptionFields): NestApplicationOptions {
  return Object.assign(new NestApplicationContextOptions(), fields);
}
