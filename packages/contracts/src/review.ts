import { z } from 'zod';

/** Stars plus an optional comment; no photos. Unlocked after payment. */
export const PostReviewRequest = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});
