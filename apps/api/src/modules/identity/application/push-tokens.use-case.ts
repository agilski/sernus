import { Inject, Injectable } from '@nestjs/common';
import type { RegisterPushTokenRequest } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/index.js';
import { PUSH_TOKEN_REPOSITORY, type PushTokenRepository } from './ports/push-token.repository.js';

/** This device's push token: set after log in (and when FCM rotates it), removed on log out. */
@Injectable()
export class PushTokensUseCase {
  constructor(
    @Inject(PUSH_TOKEN_REPOSITORY) private readonly tokens: PushTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async register({ userId, sessionId }: AuthUser, { token, platform }: RegisterPushTokenRequest): Promise<void> {
    await this.tokens.register({ id: newId(), userId, sessionId, token, platform, now: this.clock.now() });
  }

  /** Push turned off on this device. Log out removes the token by itself. */
  async remove({ sessionId }: AuthUser): Promise<void> {
    await this.tokens.removeForSession(sessionId);
  }
}
