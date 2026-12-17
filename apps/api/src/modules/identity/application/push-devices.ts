import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { PUSH_TOKEN_REPOSITORY, type PushDevice, type PushTokenRepository } from './ports/push-token.repository.js';

export type { PushDevice } from './ports/push-token.repository.js';

/** Where pushes go (exported for notifications, roadmap 10.2): logged-in devices, and forgetting dead tokens. */
@Injectable()
export class PushDevices {
  constructor(
    @Inject(PUSH_TOKEN_REPOSITORY) private readonly tokens: PushTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async devicesOf(userIds: readonly string[]): Promise<PushDevice[]> {
    return userIds.length === 0 ? [] : this.tokens.devicesOf(userIds, this.clock.now());
  }

  async forget(tokens: readonly string[]): Promise<void> {
    if (tokens.length > 0) await this.tokens.removeTokens(tokens);
  }
}
