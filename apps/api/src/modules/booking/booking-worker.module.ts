import { Module } from '@nestjs/common';
import { BookingModule } from './booking.module.js';
import { BookingTimersProcessor } from './infrastructure/booking-timers.queue.js';

/** Worker only: runs the booking timer jobs (auto-cancel, Pending reminders). */
@Module({
  imports: [BookingModule],
  providers: [BookingTimersProcessor],
})
export class BookingWorkerModule {}
