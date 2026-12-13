import { Injectable } from '@nestjs/common';
import type { TeamCommitments } from '../application/ports/team-commitments.port.js';

/** No bookings (Phase 6) exist yet: members who take jobs are free unless on a day off. */
@Injectable()
export class NoCommitmentsYet implements TeamCommitments {
  async busy() {
    return [];
  }
}
