import { Injectable } from '@nestjs/common';
import type { TeamCommitments } from '../application/ports/team-commitments.port.js';

/** No bookings (Phase 6) or days off (5.3) exist yet: every member who takes jobs is free. */
@Injectable()
export class NoCommitmentsYet implements TeamCommitments {
  async busy() {
    return [];
  }

  async daysOff() {
    return [];
  }
}
