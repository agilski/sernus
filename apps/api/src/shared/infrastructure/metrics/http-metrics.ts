import type { Meter } from '@opentelemetry/api';
import type { NextFunction, Request, Response } from 'express';

/**
 * One histogram, `http.server.request.duration` (OpenTelemetry semantic conventions): request rate,
 * latency percentiles and error rate all come from it. Labelled by the route template
 * (`/bookings/:id`), never the raw path, so ids never become metric labels.
 */
export const httpMetricsMiddleware = (meter: Meter) => {
  const duration = meter.createHistogram('http.server.request.duration', {
    description: 'Duration of HTTP server requests',
    unit: 's',
    advice: { explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] },
  });

  return (req: Request, res: Response, next: NextFunction): void => {
    const start = performance.now();
    res.once('finish', () => {
      const routePath: unknown = req.route?.path;
      duration.record((performance.now() - start) / 1000, {
        'http.request.method': req.method,
        ...(typeof routePath === 'string' ? { 'http.route': `${req.baseUrl}${routePath}` } : {}),
        'http.response.status_code': res.statusCode,
      });
    });
    next();
  };
};
