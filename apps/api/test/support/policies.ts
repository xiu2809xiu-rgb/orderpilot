import type {
  AiDestinationDecision,
  AiDestinationRequest,
} from "@orderpilot/shared";
import type {
  AccessDecision,
  AccessRequest,
} from "../../src/auth/permission-policy.js";
import { PermissionPolicy } from "../../src/auth/permission-policy.js";
import { AiDestinationPolicy } from "../../src/modules/ai/ai-destination.policy.js";

/**
 * Both policies are abstract classes that double as injection tokens, so a
 * `{ decide }` literal is refused by lint where one is expected. These pass
 * the test's own function through, and add nothing to the answer.
 */
export class FunctionAiDestinationPolicy extends AiDestinationPolicy {
  constructor(
    private readonly answer: (
      request: AiDestinationRequest,
    ) => Promise<AiDestinationDecision>,
  ) {
    super();
  }

  decide(request: AiDestinationRequest): Promise<AiDestinationDecision> {
    return this.answer(request);
  }
}

export class FunctionPermissionPolicy extends PermissionPolicy {
  constructor(
    private readonly answer: (
      request: AccessRequest,
    ) => Promise<AccessDecision>,
  ) {
    super();
  }

  decide(request: AccessRequest): Promise<AccessDecision> {
    return this.answer(request);
  }
}
