import { Injectable } from '@nestjs/common';
import type { MemberJobs } from '../application/ports/member-jobs.port.js';

/** No bookings exist until Phase 6, so no member has jobs. Bookings replace this then. */
@Injectable()
export class NoJobsYet implements MemberJobs {
  async datesWithJobs() {
    return [];
  }

  async jobsOn() {
    return [];
  }
}
