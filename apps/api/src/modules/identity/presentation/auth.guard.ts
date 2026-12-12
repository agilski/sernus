import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserKind } from '@sernus/contracts';
import { ForbiddenError, UnauthorizedError } from '../../../shared/domain/index.js';
import { ACCOUNT_KINDS, DEFAULT_ACCOUNT_KINDS, IS_PUBLIC, READS_USER, type AuthUser } from '../../../shared/presentation/auth.js';
import { AuthenticateUseCase } from '../application/authenticate.use-case.js';

const BEARER = /^Bearer ([^\s]+)$/;

/**
 * Global guard (APP_GUARD): every HTTP route needs `Authorization: Bearer <access token>` unless
 * it is `@Public()` (`@PublicWithUser()` routes check a token when there is one). The token and its session are checked on every request, so a logged-out
 * device is refused at once. `@AccountKind()` keeps customer and staff accounts apart (403); a
 * Sernus admin token works only on `@AdminRoute()` routes, which no other account reaches.
 * WebSocket connections authenticate when they connect, in the gateway (roadmap 7.1).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authenticate: AuthenticateUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets) ?? false;
    const readsUser = isPublic && (this.reflector.getAllAndOverride<boolean>(READS_USER, targets) ?? false);
    if (isPublic && !readsUser) return true;

    const req = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; user?: AuthUser }>();
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!token) {
      if (readsUser) return true;
      throw new UnauthorizedError('UNAUTHENTICATED', 'Log in');
    }
    const user = await this.authenticate.execute(token);
    if (readsUser) {
      if (DEFAULT_ACCOUNT_KINDS.includes(user.kind)) req.user = user;
      return true;
    }

    const kinds = this.reflector.getAllAndOverride<readonly UserKind[] | undefined>(ACCOUNT_KINDS, targets) ?? DEFAULT_ACCOUNT_KINDS;
    if (!kinds.includes(user.kind)) throw new ForbiddenError('This route is for another kind of account');
    req.user = user;
    return true;
  }
}
