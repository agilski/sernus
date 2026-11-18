import { z } from 'zod';

/** Launch categories. Stored as rows in the Catalog module; this list seeds them. */
export const LAUNCH_CATEGORIES = ['ac', 'architect', 'cctv', 'promotion'] as const;
export const CategorySlug = z.enum(LAUNCH_CATEGORIES);
export type CategorySlug = z.infer<typeof CategorySlug>;
