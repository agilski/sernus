import { applyDecorators, createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { UserKind } from '@sernus/contracts';
import type { AuthUser } from '../application/auth-user.js';

export type { AuthUser };

export const IS_PUBLIC = 'sernus:isPublic';
export const ACCOUNT_KINDS = 'sernus:accountKinds';
export const READS_USER = 'sernus:readsUser';

/** Every route needs a logged-in user unless marked public (sign-up, log in, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Open to guests too (browsing providers), but a request with a token is checked like any other
 * and its user (customer or staff) put on the request, for `@OptionalUser()`. A bad token gets
 * 401, so the app refreshes it instead of quietly browsing as a guest; an admin token counts as a guest.
 */
export const PublicWithUser = () => applyDecorators(SetMetadata(IS_PUBLIC, true), SetMetadata(READS_USER, true));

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

/** The logged-in user on a `@PublicWithUser()` route, or null for a guest. */
export const OptionalUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | null => {
  return ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user ?? null;
});
