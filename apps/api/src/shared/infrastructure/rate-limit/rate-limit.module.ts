import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Makes the throttler a global guard, so every route is rate limited unless it says otherwise
 * with `@SkipThrottle()` (give the reason in a comment). Global guards run in the order their
 * modules register them: import this after the domain modules, so it runs after IdentityModule's
 * auth guard and can count logged-in requests by user. `useExisting` lets tests swap the guard
 * with `overrideProvider(ThrottlerGuard)` (`overrideGuard` only reaches `@UseGuards` guards).
 */
@Module({
  providers: [ThrottlerGuard, { provide: APP_GUARD, useExisting: ThrottlerGuard }],
})
export class RateLimitModule {}
