import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { UserKind } from '@sernus/contracts';
import type { AuthUser } from '../application/auth-user.js';

export type { AuthUser };

export const IS_PUBLIC = 'sernus:isPublic';
export const ACCOUNT_KINDS = 'sernus:accountKinds';

/** Every route needs a logged-in user unless marked public (sign-up, log in, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Only these account kinds may call the route (on a controller or a handler; the handler wins).
 * Customer and staff accounts are separate, so most routes name one. Unmarked routes take either.
 */
export const AccountKind = (...kinds: UserKind[]) => SetMetadata(ACCOUNT_KINDS, kinds);

/** The authenticated user of the request (`AuthUser`). Only on routes that aren't `@Public()`. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
  if (!user) throw new Error('@CurrentUser() used on a route the auth guard did not check');
  return user;
});
