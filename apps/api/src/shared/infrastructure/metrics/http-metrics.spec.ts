import express from 'express';
import request from 'supertest';
import type { Histogram } from '@opentelemetry/sdk-metrics';
import { httpMetricsMiddleware } from './http-metrics.js';
import { createTestMeter } from './testing.js';

const appWith = (meter: Parameters<typeof httpMetricsMiddleware>[0]) => {
  const app = express();
  app.use(httpMetricsMiddleware(meter));
  app.get('/bookings/:id', (_req, res) => res.json({ ok: true }));
  app.post('/bookings', (_req, res) => res.status(422).json({}));
  return app;
};

describe('httpMetricsMiddleware', () => {
  it('records request duration by method, route template and status: rate, latency and errors come from it', async () => {
    const { meter, points } = createTestMeter();
    const app = appWith(meter);
    await request(app).get('/bookings/0193b6f2-7c1e-7000-8000-000000000001');
    await request(app).get('/bookings/0193b6f2-7c1e-7000-8000-000000000002');
    await request(app).post('/bookings');

    const recorded = await points('http.server.request.duration');
    const byAttrs = recorded.map((p) => ({ attributes: p.attributes, count: (p.value as Histogram).count }));
    expect(byAttrs).toEqual(
      expect.arrayContaining([
        { attributes: { 'http.request.method': 'GET', 'http.route': '/bookings/:id', 'http.response.status_code': 200 }, count: 2 },
        { attributes: { 'http.request.method': 'POST', 'http.route': '/bookings', 'http.response.status_code': 422 }, count: 1 },
      ]),
    );
    expect(recorded).toHaveLength(2);
  });

  it('never labels with the raw path: an unmatched request has no route', async () => {
    const { meter, points } = createTestMeter();
    await request(appWith(meter)).get('/nope/0193b6f2-7c1e-7000-8000-000000000003');
    const [point] = await points('http.server.request.duration');
    expect(point?.attributes).toEqual({ 'http.request.method': 'GET', 'http.response.status_code': 404 });
  });

  it('measures in seconds', async () => {
    const { meter, points } = createTestMeter();
    await request(appWith(meter)).get('/bookings/x');
    const [point] = await points('http.server.request.duration');
    const sum = (point?.value as Histogram | undefined)?.sum;
    expect(sum).toBeLessThan(1);
  });
});
