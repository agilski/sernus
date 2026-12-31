/** A point on the map (a customer's saved address). */
export interface MapPoint {
  lat: number;
  lng: number;
}

/** A live provider as search lists it. */
export interface ListedProvider {
  id: string;
  name: string;
  categoryId: string;
  areaIds: string[];
  /** The first gallery photo, which leads the card (there is no cover photo). */
  leadMediaId: string | null;
  profileMediaId: string | null;
  /** From `from` to the provider's base, whole metres; null without `from`. */
  distanceMeters: number | null;
  /** IANA zone of its calendar. */
  timeZone: string;
}

export interface SearchFilter {
  categoryId?: string;
  /** Keep providers serving any of these cities; none: every city. */
  areaIds: readonly string[];
  /** Name contains the text (any case), or the provider is one of `orgIds`, or in one of `categoryIds`. */
  text?: { text: string; orgIds: readonly string[]; categoryIds: readonly string[] };
  /** Nearest first from here (then by name); without it, A–Z by name. */
  from: MapPoint | null;
  offset: number;
  limit: number;
}

/** Customer-facing reads of live providers only (status `live`: never draft, in review or suspended). */
export interface ProviderSearch {
  search(filter: SearchFilter): Promise<ListedProvider[]>;
  /** These providers if live, in no particular order. */
  find(orgIds: readonly string[], from: MapPoint | null): Promise<ListedProvider[]>;
  /** Live providers whose name contains the text (any case), A–Z, at most `limit`. */
  namesMatching(text: string, limit: number): Promise<{ id: string; name: string }[]>;
  /** Which of these providers are live and taking bookings (suggestions). */
  liveAmong(orgIds: readonly string[]): Promise<string[]>;
}

export const PROVIDER_SEARCH = Symbol('ProviderSearch');
