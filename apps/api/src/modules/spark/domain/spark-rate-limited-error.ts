import { DomainError } from "../../../common/domain-error.js";

/**
 * Too many questions in a minute. `details` stays null (it is for field
 * issues), so the wait travels in `retryAfterSeconds`, which the controller
 * puts in the standard Retry-After header.
 */
export class SparkRateLimitedError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super("RATE_LIMITED", "Too many questions in a minute. Try again shortly.");
  }
}
