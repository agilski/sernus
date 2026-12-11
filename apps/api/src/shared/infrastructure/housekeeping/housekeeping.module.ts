import { Global, Module } from '@nestjs/common';
import { HousekeepingProcessor, HousekeepingScheduler } from './housekeeping.processor.js';
import { HousekeepingTasks } from './housekeeping-tasks.js';

/** API and worker: modules register their periodic tasks. */
@Global()
@Module({
  providers: [HousekeepingTasks],
  exports: [HousekeepingTasks],
})
export class HousekeepingModule {}

/** Worker only: schedules and runs them. */
@Module({
  providers: [HousekeepingScheduler, HousekeepingProcessor],
})
export class HousekeepingWorkerModule {}
