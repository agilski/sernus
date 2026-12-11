import { Global, Module } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP } from '../../application/access/membership-lookup.port.js';
import { MembershipRegistry } from './membership-registry.js';

/** Who is in which provider team, for every module; the providers module fills it in. */
@Global()
@Module({
  providers: [MembershipRegistry, { provide: MEMBERSHIP_LOOKUP, useExisting: MembershipRegistry }],
  exports: [MembershipRegistry, MEMBERSHIP_LOOKUP],
})
export class AccessModule {}
