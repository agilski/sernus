import { Inject, Injectable } from '@nestjs/common';
import type { ProviderMemberRole } from '@sernus/contracts';
import { ACCOUNT_NAMES, type AccountNames } from './ports/account-names.port.js';
import { TEAM_REPOSITORY, type TeamRepository } from './ports/team.repository.js';

/** The team's active members with names and roles (exported for dispatch's assign picker). */
@Injectable()
export class TeamRoster {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
  ) {}

  async members(orgId: string): Promise<{ memberId: string; name: string | null; role: ProviderMemberRole }[]> {
    const members = await this.team.listActive(orgId);
    const names = await this.names.namesOf(members.map((m) => m.userId));
    return members.map((m) => ({ memberId: m.id, name: names.get(m.userId) ?? null, role: m.role }));
  }

  /** The user's active membership id in this team (My jobs), else null. */
  async memberIdOf(orgId: string, userId: string): Promise<string | null> {
    return (await this.team.listActive(orgId)).find((m) => m.userId === userId)?.id ?? null;
  }

  /** The accounts of the team's active Owner and Admins (shared Needs action pushes, 10.2). */
  async managerUserIds(orgId: string): Promise<string[]> {
    return (await this.team.listActive(orgId)).filter((m) => m.role === 'owner' || m.role === 'admin').map((m) => m.userId);
  }

  /** The account of an active member of this team, else null (chat's operator rooms, roadmap 7.2). */
  async userIdOf(orgId: string, memberId: string): Promise<string | null> {
    return (await this.team.listActive(orgId)).find((m) => m.id === memberId)?.userId ?? null;
  }
}
