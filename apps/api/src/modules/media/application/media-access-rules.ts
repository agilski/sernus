import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../shared/application/auth-user.js';

/** Whether `viewer` may see files attached to the subject with this id (a booking, a chat thread, …). */
export type MediaAccessRule = (viewer: AuthUser, subjectId: string) => Promise<boolean>;

/**
 * Who may see an attached file, decided by the module that owns its subject. That module registers
 * once, in `onModuleInit`: `rules.allow('booking', (viewer, bookingId) => …)`. A subject type with
 * no rule is visible to its uploader only.
 */
@Injectable()
export class MediaAccessRules {
  readonly #rules = new Map<string, MediaAccessRule>();

  allow(subjectType: string, rule: MediaAccessRule): void {
    if (this.#rules.has(subjectType)) throw new Error(`A media access rule for "${subjectType}" is already registered`);
    this.#rules.set(subjectType, rule);
  }

  async allows(viewer: AuthUser, subject: { type: string; id: string }): Promise<boolean> {
    const rule = this.#rules.get(subject.type);
    return rule ? rule(viewer, subject.id) : false;
  }
}
