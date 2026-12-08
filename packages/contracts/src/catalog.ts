import { z } from 'zod';

/** Launch categories. Stored as rows in the Catalog module; this list seeds them. */
export const LAUNCH_CATEGORIES = ['ac', 'stove', 'massage', 'event_organizer'] as const;
export const CategorySlug = z.enum(LAUNCH_CATEGORIES);
export type CategorySlug = z.infer<typeof CategorySlug>;

/** Standard Service (Book Now) or Service by Quote (Request a Quote). Also the booking's type. */
export const ServiceType = z.enum(['standard', 'quote']);
export type ServiceType = z.infer<typeof ServiceType>;
