import { z } from 'zod';
import { UtcTimestamp } from './common.js';

export const LocationPoint = z.object({
  clientPointId: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
  recordedAt: UtcTimestamp,
});

/** POST /tracking/:bookingId/points — batched, idempotent on clientPointId. */
export const PostLocationPointsRequest = z.object({
  points: z.array(LocationPoint).min(1).max(200),
});
