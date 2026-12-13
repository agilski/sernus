import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';

/**
 * Which sessions can still be used (exported for the socket gateway, roadmap 7.1): a socket outlives
 * its 15-minute access token, so the gateway re-checks its session every minute.
 */
@Injectable()
export class SessionStatus {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async activeOf(sessionIds: readonly string[]): Promise<Set<string>> {
    const now = this.clock.now();
    const found = await Promise.all([...new Set(sessionIds)].map((id) => this.sessions.findById(id)));
    return new Set(found.filter((s) => s !== null && !s.props().endedAt && now < s.props().expiresAt).map((s) => s!.id));
  }
}
