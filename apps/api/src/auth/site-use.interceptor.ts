import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { Observable } from "rxjs";
import { SiteUse } from "../redis/site-use.js";
import { authOf, type AuthedRequest } from "./auth-context.js";

/**
 * Notes that somebody uses the site: with every request of a signed-in person
 * that the guards let in. A stranger at the sign-in page, or a robot that tries
 * addresses, is nobody the background jobs have to hurry for.
 */
@Injectable()
export class SiteUseInterceptor implements NestInterceptor {
  constructor(@Inject(SiteUse) private readonly use: SiteUse) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (authOf(request)) this.use.note();
    return next.handle();
  }
}
