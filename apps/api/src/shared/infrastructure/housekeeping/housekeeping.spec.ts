import type { Job, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { HousekeepingProcessor, HousekeepingScheduler } from './housekeeping.processor.js';
import { HousekeepingTasks } from './housekeeping-tasks.js';

const logger = { info: vi.fn(), warn: vi.fn() } as unknown as PinoLogger;

describe('HousekeepingTasks', () => {
  it('refuses the same task name twice', () => {
    const tasks = new HousekeepingTasks();
    tasks.every('media.clean-up', 60_000, vi.fn());
    expect(() => tasks.every('media.clean-up', 60_000, vi.fn())).toThrow(/already registered/);
  });
});

describe('HousekeepingScheduler (worker start)', () => {
  it('puts one BullMQ job scheduler per task, so a task runs once per interval however many workers run', async () => {
    const tasks = new HousekeepingTasks();
    tasks.every('media.clean-up', 3_600_000, vi.fn());
    tasks.every('tracking.retention', 86_400_000, vi.fn());
    const upsertJobScheduler = vi.fn();
    await new HousekeepingScheduler(tasks, { upsertJobScheduler } as unknown as Queue).onApplicationBootstrap();
    expect(upsertJobScheduler).toHaveBeenCalledWith('media.clean-up', { every: 3_600_000 }, { name: 'media.clean-up' });
    expect(upsertJobScheduler).toHaveBeenCalledWith('tracking.retention', { every: 86_400_000 }, { name: 'tracking.retention' });
  });
});

describe('HousekeepingProcessor', () => {
  it('runs the task the job names', async () => {
    const tasks = new HousekeepingTasks();
    const run = vi.fn().mockResolvedValue(3);
    tasks.every('media.clean-up', 60_000, run);
    await new HousekeepingProcessor(tasks, logger).process({ name: 'media.clean-up' } as Job);
    expect(run).toHaveBeenCalledOnce();
  });

  it('skips a job whose task is gone (renamed or removed)', async () => {
    await expect(new HousekeepingProcessor(new HousekeepingTasks(), logger).process({ name: 'old.task' } as Job)).resolves.toBeUndefined();
  });
});
