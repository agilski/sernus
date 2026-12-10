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
 * Customer and staff accounts are separate, so most routes name one. Unmarked routes take customer
 * and staff accounts, never a Sernus admin.
 */
export const AccountKind = (...kinds: UserKind[]) => SetMetadata(ACCOUNT_KINDS, kinds);

/** Account kinds an unmarked route accepts: a Sernus admin reaches only `@AdminRoute()` routes. */
export const DEFAULT_ACCOUNT_KINDS: readonly UserKind[] = ['customer', 'staff'];

/** Sernus admin routes (`/admin/...`): only admin accounts; customer and staff tokens get 403. */
export const AdminRoute = () => AccountKind('admin');

/** The authenticated user of the request (`AuthUser`). Only on routes that aren't `@Public()`. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
  if (!user) throw new Error('@CurrentUser() used on a route the auth guard did not check');
  return user;
});
