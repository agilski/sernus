/** The parts of a reverse-geocoded place (expo-location's `LocationGeocodedAddress`) this app reads. */
export interface Place {
  formattedAddress?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  district?: string | null;
  city?: string | null;
  subregion?: string | null;
  postalCode?: string | null;
}

/** One address line for the map pin: the phone's full address, else its parts joined (no blanks or repeats). */
export function placeAddress(place: Place | undefined): string {
  if (!place) return '';
  if (place.formattedAddress?.trim()) return place.formattedAddress.trim();
  const street = [place.street, place.streetNumber].filter((p) => p?.trim()).join(' ');
  const parts = [street, place.district, place.city, place.subregion, place.postalCode].map((p) => p?.trim() ?? '').filter(Boolean);
  return [...new Set(parts)].join(', ');
}
