import type { ProviderMemberRole, ProviderOrgStatus } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';

interface ProviderOrgProps {
  id: string;
  /** Set in setup step 1. */
  name: string | null;
  status: ProviderOrgStatus;
  /** Catalog category id (no relation across schemas); one per provider, locked once approved. */
  categoryId: string | null;
  createdAt: Date;
  /** Optimistic lock for status changes and edits from several team members. */
  version: number;
}

export interface MemberProps {
  id: string;
  orgId: string;
  userId: string;
  role: ProviderMemberRole;
  joinedAt: Date;
  /** Set when removed: access ends at once (the membership lookup only sees active members). */
  removedAt: Date | null;
}

/**
 * A provider business. It starts as a draft the Owner sets up (9 steps), is submitted for Sernus
 * review and only becomes visible to customers once live (roadmap 3.5).
 */
export class ProviderOrg extends AggregateRoot {
  private constructor(private props: ProviderOrgProps) {
    super();
  }

  /** A staff account starts a business: a nameless draft, with the starter as its Owner. */
  static start(input: { orgId: string; memberId: string; userId: string; now: Date }): { org: ProviderOrg; owner: MemberProps } {
    const org = new ProviderOrg({ id: input.orgId, name: null, status: 'draft', categoryId: null, createdAt: input.now, version: 1 });
    const owner: MemberProps = { id: input.memberId, orgId: input.orgId, userId: input.userId, role: 'owner', joinedAt: input.now, removedAt: null };
    return { org, owner };
  }

  static restore(props: ProviderOrgProps): ProviderOrg {
    return new ProviderOrg({ ...props });
  }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get status() { return this.props.status; }
  get categoryId() { return this.props.categoryId; }
  get createdAt() { return this.props.createdAt; }
  get version() { return this.props.version; }
}
