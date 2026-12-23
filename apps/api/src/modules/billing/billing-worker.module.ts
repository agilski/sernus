import { Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, systemClock, type Clock } from '../../shared/application/clock.js';
import { METER, type Meter } from '../../shared/infrastructure/metrics/metrics.module.js';
import { IssueStatementsUseCase } from './application/statements.js';
import { BillingModule } from './billing.module.js';
import { PaymentTimersProcessor } from './infrastructure/payment-timers.queue.js';

/**
 * `sernus.billing.statements_missing`: businesses with activity last month (WIB) and no statement for
 * it yet. The "Statement job missed" alert fires when it is above 0 after 09:00 WIB on the 1st.
 */
@Injectable()
class StatementMetrics implements OnModuleInit {
  constructor(
    @Inject(METER) private readonly meter: Meter,
    private readonly statements: IssueStatementsUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.meter
      .createObservableGauge('sernus.billing.statements_missing', { description: 'Businesses still missing last month’s admin fee statement' })
      .addCallback(async (result) => {
        result.observe(await this.statements.missing(this.clock.now()));
      });
  }
}

/** Worker only: runs the stuck-payment reminder jobs and reports missing statements (one reporter). */
@Module({
  imports: [BillingModule],
  providers: [PaymentTimersProcessor, StatementMetrics, { provide: CLOCK, useValue: systemClock }],
})
export class BillingWorkerModule {}
