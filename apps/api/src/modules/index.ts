import { IdentityModule } from './identity/identity.module.js';
import { ProvidersModule } from './providers/providers.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { SchedulingModule } from './scheduling/scheduling.module.js';
import { BookingModule } from './booking/booking.module.js';
import { DispatchModule } from './dispatch/dispatch.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { TrackingModule } from './tracking/tracking.module.js';
import { BillingModule } from './billing/billing.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { MediaModule } from './media/media.module.js';
import { SupportModule } from './support/support.module.js';

/** All bounded-context modules, in dependency-friendly order. */
export const DOMAIN_MODULES = [
  IdentityModule,
  ProvidersModule,
  CatalogModule,
  SchedulingModule,
  BookingModule,
  DispatchModule,
  MessagingModule,
  TrackingModule,
  BillingModule,
  ReviewsModule,
  NotificationsModule,
  MediaModule,
  SupportModule,
];
