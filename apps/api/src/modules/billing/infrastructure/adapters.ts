import { Injectable } from '@nestjs/common';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { FinishJobUseCase } from '../../booking/application/job-work.js';
import { JobMembers } from '../../booking/application/job-members.js';
import type { BillingJobs, FinishingJob } from '../application/ports/billing.ports.js';

/** Booking's Finish and who is on the job, for billing. */
@Injectable()
export class BillingJobsAdapter implements BillingJobs {
  constructor(
    private readonly finishJob: FinishJobUseCase,
    private readonly members: JobMembers,
  ) {}

  finish(member: MemberContext, bookingId: string, version: number, issue: (job: FinishingJob) => Promise<void>) {
    return this.finishJob.execute(member, bookingId, { version }, issue);
  }

  async onTheJob(member: MemberContext, bookingId: string) {
    return (await this.members.actorOf(member, bookingId)).actor.assigned;
  }
}
