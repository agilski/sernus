import type { AreaStatus, LocalizedText } from '@sernus/contracts';

interface AreaProps {
  id: string;
  slug: string;
  name: LocalizedText;
  status: AreaStatus;
  /** Hidden from new providers and customer search (product.md → Sernus admin). */
  hidden: boolean;
  sortOrder: number;
}

/** A city: live (Bekasi at launch) or coming soon (Jakarta, Bogor, Depok, Tangerang). */
export class Area {
  private constructor(private props: AreaProps) {}

  static restore(props: AreaProps): Area {
    return new Area({ ...props });
  }

  get id() { return this.props.id; }
  get slug() { return this.props.slug; }
  get name() { return this.props.name; }
  get status() { return this.props.status; }
  get sortOrder() { return this.props.sortOrder; }
  get isVisible() { return !this.props.hidden; }
  /** Providers can cover it and customers can pick it. */
  get isServed() { return this.isVisible && this.props.status === 'live'; }

  hide(): void {
    this.props.hidden = true;
  }
}
