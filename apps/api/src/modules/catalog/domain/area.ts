import { LocalizedText, type AreaStatus } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/errors.js';

interface AreaProps {
  id: string;
  slug: string;
  name: LocalizedText;
  status: AreaStatus;
  /** Hidden from new providers and customer search (product.md → Sernus admin). */
  hidden: boolean;
  sortOrder: number;
  /** Its city boundary is loaded (by migration); needed to go live, since bookings check it. */
  boundaryLoaded: boolean;
  /** Bumped on every save; an admin's change names the version it saw. */
  version: number;
}

type RestoreProps = Omit<AreaProps, 'boundaryLoaded' | 'version'> & Partial<Pick<AreaProps, 'boundaryLoaded' | 'version'>>;

const parseName = (input: unknown): LocalizedText => {
  const name = LocalizedText.safeParse(input);
  if (!name.success) throw new RuleViolationError('AREA_NAME_INVALID', 'An area needs an English name');
  return name.data;
};

/**
 * A city: live (Bekasi at launch) or coming soon (Jakarta, Bogor, Depok, Tangerang). New cities
 * arrive by migration with their boundary; S01 renames, reorders, hides and shows them, and sets a
 * coming-soon one live once its boundary is loaded (13.3).
 */
export class Area {
  private constructor(private props: AreaProps) {}

  static restore({ boundaryLoaded = false, version = 0, ...props }: RestoreProps): Area {
    return new Area({ ...props, boundaryLoaded, version });
  }

  get id() { return this.props.id; }
  get slug() { return this.props.slug; }
  get name() { return this.props.name; }
  get status() { return this.props.status; }
  get sortOrder() { return this.props.sortOrder; }
  get hidden() { return this.props.hidden; }
  get boundaryLoaded() { return this.props.boundaryLoaded; }
  get version() { return this.props.version; }
  get isVisible() { return !this.props.hidden; }
  /** Providers can newly cover it and customers can pick it. */
  get isServed() { return this.isVisible && this.props.status === 'live'; }

  rename(name: LocalizedText): void {
    this.props.name = parseName(name);
  }

  /** No new picks and no customer city filter; businesses already serving it carry on. */
  hide(): void {
    if (this.props.hidden) throw new RuleViolationError('AREA_ALREADY_HIDDEN', 'The area is already hidden');
    this.props.hidden = true;
  }

  show(): void {
    if (!this.props.hidden) throw new RuleViolationError('AREA_NOT_HIDDEN', 'The area is not hidden');
    this.props.hidden = false;
  }

  goLive(): void {
    if (this.props.status === 'live') throw new RuleViolationError('AREA_ALREADY_LIVE', 'The area is already live');
    if (!this.props.boundaryLoaded) throw new RuleViolationError('AREA_BOUNDARY_MISSING', 'Load the city boundary before going live');
    this.props.status = 'live';
  }

  moveTo(sortOrder: number): void {
    this.props.sortOrder = sortOrder;
  }
}
