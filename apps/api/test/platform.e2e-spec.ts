import { Body, Controller, Get, Post, type INestApplication } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { Test } from '@nestjs/testing';
import { ApiError } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { NotFoundError } from '../src/shared/domain/errors.js';
import { Public } from '../src/shared/presentation/auth.js';
import { METER } from '../src/shared/infrastructure/metrics/metrics.module.js';
import { createTestMeter } from '../src/shared/infrastructure/metrics/testing.js';

const EchoRequest = z.object({ name: z.string().min(2) });
let handlerRuns = 0;

@Public()
@Controller('platform-test')
class PlatformTestController {
  @Post('echo')
  @Idempotent()
  echo(@Body({ schema: EchoRequest }) body: z.infer<typeof EchoRequest>) {
    handlerRuns += 1;
    return { hello: body.name, run: handlerRuns };
  }

  @Get('items/:id')
  item() {
    return { ok: true };
  }

  @Get('missing')
  missing() {
    throw new NotFoundError('Booking not found');
  }

  @Get('boom')
  boom() {
    throw new Error('secret internals');
  }
}

// Requires Postgres and Redis: `pnpm infra:up` from the repo root, and apps/api/.env.
describe('API platform (e2e)', () => {
  let app: INestApplication<App>;
  const testMeter = createTestMeter();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [PlatformTestController],
    })
      .overrideProvider(METER)
      .useValue(testMeter.meter)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('echoes a safe x-request-id and generates one otherwise', async () => {
    const sent = await request(app.getHttpServer()).get('/health').set('x-request-id', 'trace-abc');
    expect(sent.headers['x-request-id']).toBe('trace-abc');
    const generated = await request(app.getHttpServer()).get('/health');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('records request metrics by route template, never the raw path', async () => {
    await request(app.getHttpServer()).get('/platform-test/items/0193b6f2-7c1e-7000-8000-00000000abcd');
    const points = await testMeter.points('http.server.request.duration');
    const routes = points.map((p) => p.attributes['http.route']);
    expect(routes).toContain('/platform-test/items/:id');
    expect(routes.some((r) => String(r).includes('abcd'))).toBe(false);
  });

  it('maps a domain error to the ApiError body with the request id', async () => {
    const res = await request(app.getHttpServer()).get('/platform-test/missing').set('x-request-id', 'trace-404');
    expect(res.status).toBe(404);
    expect(ApiError.parse(res.body).error).toEqual({ code: 'NOT_FOUND', message: 'Booking not found', requestId: 'trace-404' });
  });

  it('hides unexpected errors behind a 500', async () => {
    const res = await request(app.getHttpServer()).get('/platform-test/boom');
    expect(res.status).toBe(500);
    expect(ApiError.parse(res.body).error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret internals');
  });

  it('validates bodies with Zod schemas and lists the issues', async () => {
    const res = await request(app.getHttpServer()).post('/platform-test/echo').send({ name: 'x' });
    expect(res.status).toBe(400);
    expect(ApiError.parse(res.body).error).toMatchObject({ code: 'VALIDATION_FAILED', issues: [{ path: 'name' }] });
  });

  it('replays an idempotent write instead of running it twice', async () => {
    const key = `key-${Date.now()}`;
    const first = await request(app.getHttpServer()).post('/platform-test/echo').set('Idempotency-Key', key).send({ name: 'Rudi' });
    const retry = await request(app.getHttpServer()).post('/platform-test/echo').set('Idempotency-Key', key).send({ name: 'Rudi' });
    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect(retry.headers['idempotent-replayed']).toBe('true');
  });

  it('refuses a reused key with a different body', async () => {
    const key = `key-reuse-${Date.now()}`;
    await request(app.getHttpServer()).post('/platform-test/echo').set('Idempotency-Key', key).send({ name: 'Rudi' });
    const reused = await request(app.getHttpServer()).post('/platform-test/echo').set('Idempotency-Key', key).send({ name: 'Siti' });
    expect(reused.status).toBe(422);
    expect(ApiError.parse(reused.body).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});
