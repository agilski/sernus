import { Injectable } from '@nestjs/common';
import type { JobTransfers } from '../../application/access/job-transfers.port.js';

/** `JOB_TRANSFERS` for providers; dispatch registers its source at start-up. Fails closed until then. */
@Injectable()
export class JobTransfersRegistry implements JobTransfers {
  #source: JobTransfers | null = null;

  use(source: JobTransfers): void {
    if (this.#source) throw new Error('A job transfers source is already registered');
    this.#source = source;
  }

  async jobsOf(orgId: string, memberId: string) {
    return this.source().jobsOf(orgId, memberId);
  }

  async transfer(input: Parameters<JobTransfers['transfer']>[0]) {
    return this.source().transfer(input);
  }

  private source(): JobTransfers {
    if (!this.#source) throw new Error('No job transfers source registered');
    return this.#source;
  }
}
