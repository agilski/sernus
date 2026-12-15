import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { DomainEvent } from '../src/shared/domain/domain-event.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers, type OutboxEventMessage } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { OutboxRelay } from '../src/shared/infrastructure/outbox/outbox.relay.js';
import { OutboxWriter } from '../src/shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { currentRequestId, runWithRequestContext } from '../src/shared/infrastructure/request-context/request-context.js';
import { WorkerModule } from '../src/worker.module.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.
const RUN = `OutboxTest${Date.now()}`;
const event = (name: string, payload: Record<string, unknown> = {}): DomainEvent => ({
  type: `${RUN}.${name}`,
  occurredAt: new Date(),
  payload,
});

const waitFor = async (check: () => boolean, timeoutMs = 8000): Promise<void> => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for the outbox');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

describe('Transactional outbox (e2e)', () => {
  let app: INestApplicationContext;
  let prisma: PrismaService;
  let writer: OutboxWriter;
  let relay: OutboxRelay;
  let handlers: OutboxHandlers;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    app = moduleRef;
    prisma = app.get(PrismaService);
    writer = app.get(OutboxWriter);
    relay = app.get(OutboxRelay);
    handlers = app.get(OutboxHandlers);
    // Other e2e files leave their events unpublished (no worker runs there). The relay takes the
    // oldest batch first, so that backlog would delay this file's events: set it aside.
    await prisma.outboxEvent.updateMany({ where: { publishedAt: null }, data: { publishedAt: new Date() } });
    await app.init();
  });

  afterAll(async () => {
    await prisma.outboxEvent.deleteMany({ where: { type: { startsWith: RUN } } });
    await app.close();
  });

  const rowsOf = (type: string) => prisma.outboxEvent.findMany({ where: { type } });

  it('writes the event with the state change, and the request id', async () => {
    const e = event('Committed', { bookingId: 'b-1' });
    await runWithRequestContext({ requestId: 'req-outbox-1' }, () => prisma.$transaction((tx) => writer.append(tx, [e])));
    const [row] = await rowsOf(e.type);
    expect(row).toMatchObject({ payload: { bookingId: 'b-1' }, requestId: 'req-outbox-1', publishedAt: null });
  });

  it('writes nothing when the transaction rolls back', async () => {
    const e = event('RolledBack');
    await expect(
      prisma.$transaction(async (tx) => {
        await writer.append(tx, [e]);
        throw new Error('state change failed');
      }),
    ).rejects.toThrow('state change failed');
    expect(await rowsOf(e.type)).toHaveLength(0);
  });

  it('delivers a committed event to every handler, in the request context that raised it', async () => {
    const e = event('Delivered', { bookingId: 'b-2' });
    const received: { handler: string; event: OutboxEventMessage; requestId: string | undefined }[] = [];
    handlers.on(e.type, 'test.first', (message) => void received.push({ handler: 'first', event: message, requestId: currentRequestId() }));
    handlers.on(e.type, 'test.second', (message) => void received.push({ handler: 'second', event: message, requestId: currentRequestId() }));

    await runWithRequestContext({ requestId: 'req-outbox-2' }, () => prisma.$transaction((tx) => writer.append(tx, [e])));
    await relay.publishPending();
    await waitFor(() => received.length === 2);

    expect(received.map((r) => r.handler).sort()).toEqual(['first', 'second']);
    expect(received[0]?.event).toMatchObject({ type: e.type, payload: { bookingId: 'b-2' } });
    expect(received.every((r) => r.requestId === 'req-outbox-2')).toBe(true);
    const [row] = await rowsOf(e.type);
    expect(row?.publishedAt).toBeInstanceOf(Date);
  });

  it('retries a failing handler without running the others again', async () => {
    const e = event('Retried');
    let flakyRuns = 0;
    let steadyRuns = 0;
    handlers.on(e.type, 'test.flaky', () => {
      flakyRuns += 1;
      if (flakyRuns === 1) throw new Error('temporary failure');
    });
    handlers.on(e.type, 'test.steady', () => {
      steadyRuns += 1;
    });

    await prisma.$transaction((tx) => writer.append(tx, [e]));
    await relay.publishPending();
    await waitFor(() => flakyRuns === 2, 10_000);

    expect(steadyRuns).toBe(1);
  }, 15_000);

  it('publishes each event once', async () => {
    const e = event('Once');
    let runs = 0;
    handlers.on(e.type, 'test.count', () => {
      runs += 1;
    });
    await prisma.$transaction((tx) => writer.append(tx, [e]));
    await relay.publishPending();
    await relay.publishPending();
    await waitFor(() => runs === 1);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(runs).toBe(1);
  });

  it('reports how old the oldest unpublished event is', async () => {
    // Drain everything first: other specs leave more than one batch (100) unpublished, as no worker runs here.
    while ((await relay.publishPending()) > 0) {
      // keep going until nothing is left
    }
    expect(await relay.oldestUnpublishedAgeMs()).toBe(0);
    await prisma.outboxEvent.create({
      data: { id: newId(), type: `${RUN}.Lagging`, payload: {}, occurredAt: new Date(Date.now() - 60_000) },
    });
    expect(await relay.oldestUnpublishedAgeMs()).toBeGreaterThanOrEqual(60_000);
  });
});
