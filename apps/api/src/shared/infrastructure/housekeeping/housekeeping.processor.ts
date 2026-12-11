import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../queues/queue-names.js';
import { HousekeepingTasks } from './housekeeping-tasks.js';

/** Worker start: one job scheduler per task (upsert, so restarts and several workers don't duplicate it). */
@Injectable()
export class HousekeepingScheduler implements OnApplicationBootstrap {
  constructor(
    private readonly tasks: HousekeepingTasks,
    @InjectQueue(QueueName.Housekeeping) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    for (const task of this.tasks.all()) {
      await this.queue.upsertJobScheduler(task.name, { every: task.intervalMs }, { name: task.name });
    }
  }
}

/** Worker only. Runs the task a scheduled job names; a failure is logged and waits for the next run. */
@Processor(QueueName.Housekeeping)
export class HousekeepingProcessor extends WorkerHost {
  constructor(
    private readonly tasks: HousekeepingTasks,
    @InjectPinoLogger(HousekeepingProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    const task = this.tasks.get(job.name);
    if (!task) {
      this.logger.warn({ task: job.name, event: 'housekeeping.task_missing' }, 'No housekeeping task for job; skipped');
      return;
    }
    const started = Date.now();
    const result = await task.run();
    this.logger.info(
      { task: task.name, event: 'housekeeping.ran', durationMs: Date.now() - started, ...(typeof result === 'number' && { count: result }) },
      'Housekeeping task ran',
    );
  }
}
