import { Module } from '@nestjs/common';
import { BillingModule } from './billing.module.js';
import { PaymentTimersProcessor } from './infrastructure/payment-timers.queue.js';

/** Worker only: runs the stuck-payment reminder jobs. */
@Module({
  imports: [BillingModule],
  providers: [PaymentTimersProcessor],
})
export class BillingWorkerModule {}
