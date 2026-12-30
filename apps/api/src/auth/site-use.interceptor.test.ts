import type { CallHandler, ExecutionContext } from "@nestjs/common";
import { firstValueFrom, of } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import type { SiteUse } from "../redis/site-use.js";
import { SiteUseInterceptor } from "./site-use.interceptor.js";

async function answered(request: object) {
  const note = vi.fn();
  const interceptor = new SiteUseInterceptor({ note } as unknown as SiteUse);
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const next: CallHandler<unknown> = { handle: () => of("the answer") };
  const answer = await firstValueFrom(interceptor.intercept(context, next));
  return { note, answer };
}

describe("a request that the guards let in", () => {
  it("of a signed-in person is a use of the site", async () => {
    const { note, answer } = await answered({ auth: { sessionId: "s" } });
    expect(note).toHaveBeenCalledTimes(1);
    expect(answer).toBe("the answer");
  });

  it("of anybody else is not, and is answered all the same", async () => {
    const { note, answer } = await answered({});
    expect(note).not.toHaveBeenCalled();
    expect(answer).toBe("the answer");
  });
});
