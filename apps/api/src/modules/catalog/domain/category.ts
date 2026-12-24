import { BriefFields, CategorySlug, LocalizedText, OTHER_CATEGORY, type BriefFieldDefinition, type DoerTitle, type DurationPreset, type ServiceType, type WorkWord } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/errors.js';

/** product.md → Category rules. Set per category by Sernus admins. */
export interface CategoryRules {
  workWord: WorkWord;
  doerTitle: DoerTitle;
  evidencePhotosRequired: boolean;
  /** Extra questions of a quote brief (several allowed, or none). */
  briefFields: BriefFieldDefinition[];
  durationPreset: DurationPreset;
  serviceTypes: ServiceType[];
}

const AC: CategoryRules = {
  workWord: 'job',
  doerTitle: 'technician',
  evidencePhotosRequired: true,
  briefFields: [{ key: 'units', type: 'number', label: { en: 'Number of units' }, required: true, min: 1 }],
  durationPreset: 'hours',
  serviceTypes: ['standard', 'quote'],
};

/** The launch values (also in the catalog migration's seed). */
export const LAUNCH_CATEGORY_RULES = {
  ac: AC,
  stove: AC,
  massage: { ...AC, workWord: 'session', doerTitle: 'therapist', evidencePhotosRequired: false, briefFields: [] },
  event_organizer: { ...AC, workWord: 'event', doerTitle: 'person_in_charge', briefFields: [{ key: 'guest_count', type: 'number', label: { en: 'Guest count' }, required: true, min: 1 }], durationPreset: 'full_day' },
  /** Providers whose category isn't listed yet (they type a suggestion): AC's rules, no brief questions. */
  other: { ...AC, briefFields: [] },
} as const satisfies Record<string, CategoryRules>;

const copy = (rules: CategoryRules): CategoryRules => ({
  ...rules,
  serviceTypes: [...rules.serviceTypes],
  briefFields: rules.briefFields.map((f) => ({ ...f, label: { ...f.label } })),
});

interface CategoryProps {
  id: string;
  slug: string;
  name: LocalizedText;
  sortOrder: number;
  rules: CategoryRules;
  /** Hidden by Sernus (13.3): new businesses can't pick it; those in it keep working. */
  hidden: boolean;
  /** Bumped on every save; an admin's change names the version it saw. */
  version: number;
}

type RestoreProps = Omit<CategoryProps, 'hidden' | 'version'> & Partial<Pick<CategoryProps, 'hidden' | 'version'>>;

const parseName = (input: LocalizedText): LocalizedText => {
  const name = LocalizedText.safeParse(input);
  if (!name.success) throw new RuleViolationError('CATEGORY_NAME_INVALID', 'A category needs an English name');
  return name.data;
};

/** One service category. Every provider has exactly one; its rules set the words and a few work rules. */
export class Category {
  private constructor(private props: CategoryProps) {}

  /** A new category starts with the AC rules until an admin changes them. */
  static create(input: { id: string; slug: string; name: LocalizedText; sortOrder: number }): Category {
    if (!CategorySlug.safeParse(input.slug).success) throw new RuleViolationError('CATEGORY_SLUG_INVALID', 'Use lowercase words joined by _');
    return new Category({ ...input, name: parseName(input.name), rules: copy(AC), hidden: false, version: 0 });
  }

  static restore(props: RestoreProps): Category {
    return new Category({ hidden: false, version: 0, ...props, rules: copy(props.rules) });
  }

  get id() { return this.props.id; }
  get slug() { return this.props.slug; }
  get name() { return this.props.name; }
  get sortOrder() { return this.props.sortOrder; }
  get rules(): CategoryRules { return copy(this.props.rules); }
  get hidden() { return this.props.hidden; }
  get version() { return this.props.version; }

  allows(type: ServiceType): boolean {
    return this.props.rules.serviceTypes.includes(type);
  }

  changeRules(rules: CategoryRules): void {
    if (rules.serviceTypes.length === 0) throw new RuleViolationError('CATEGORY_NEEDS_SERVICE_TYPE', 'Allow at least one service type');
    const briefFields = BriefFields.safeParse(rules.briefFields);
    if (!briefFields.success) {
      throw new RuleViolationError('CATEGORY_BRIEF_FIELDS_INVALID', 'Brief fields need unique keys, at most 10, and min not above max');
    }
    this.props.rules = copy({ ...rules, serviceTypes: [...new Set(rules.serviceTypes)], briefFields: briefFields.data });
  }

  /** Sernus edits the category (13.3): name and every rule; applies to every business in it at once. */
  edit({ name, rules }: { name: LocalizedText; rules: CategoryRules }): void {
    const parsed = parseName(name);
    this.changeRules(rules);
    this.props.name = parsed;
  }

  hide(): void {
    this.#assertNotOther();
    if (this.props.hidden) throw new RuleViolationError('CATEGORY_ALREADY_HIDDEN', 'This category is already hidden');
    this.props.hidden = true;
  }

  show(): void {
    if (!this.props.hidden) throw new RuleViolationError('CATEGORY_NOT_HIDDEN', 'This category is not hidden');
    this.props.hidden = false;
  }

  /**
   * Deleted only once hidden (so no new business can pick it meanwhile) and with no business in
   * it. Businesses leave a category only when Sernus moves them out of Other, so "none now" means
   * "never used" for every other category.
   */
  assertDeletable(businesses: number): void {
    this.#assertNotOther();
    if (!this.props.hidden) throw new RuleViolationError('CATEGORY_NOT_HIDDEN', 'Hide the category before deleting it');
    if (businesses > 0) throw new RuleViolationError('CATEGORY_IN_USE', 'Businesses are in this category', { businesses });
  }

  moveTo(sortOrder: number): void {
    this.props.sortOrder = sortOrder;
  }

  /** Other takes businesses whose category isn't listed yet: it always stays. */
  #assertNotOther(): void {
    if (this.props.slug === OTHER_CATEGORY) throw new RuleViolationError('CATEGORY_REQUIRED', 'Other is always kept');
  }
}
