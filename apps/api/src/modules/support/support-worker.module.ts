import { Module } from '@nestjs/common';
import { SupportTimersProcessor } from './infrastructure/support-timers.queue.js';
import { SupportModule } from './support.module.js';

/** Worker only: runs the refund request reminders and the missed date. */
@Module({
  imports: [SupportModule],
  providers: [SupportTimersProcessor],
})
export class SupportWorkerModule {}
