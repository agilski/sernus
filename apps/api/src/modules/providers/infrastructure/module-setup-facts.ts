import { Injectable } from '@nestjs/common';
import { SetupStepKey } from '@sernus/contracts';
import type { SetupFacts } from '../application/ports/setup-facts.port.js';

/**
 * No setup step can be completed yet: each one is wired to the data it saves as that step is
 * built (roadmap 3.3 business basics, location, payment, KTP, hours, photos, links; 3.4 services;
 * 3.6 team).
 */
@Injectable()
export class ModuleSetupFacts implements SetupFacts {
  async of(): Promise<Record<SetupStepKey, boolean>> {
    return Object.fromEntries(SetupStepKey.options.map((key) => [key, false])) as Record<SetupStepKey, boolean>;
  }
}
