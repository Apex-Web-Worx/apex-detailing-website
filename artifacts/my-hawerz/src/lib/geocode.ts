/**
 * Local-only place helpers — no third-party geocode calls from the browser.
 * Addresses are typed by the user; timezone comes from the device when possible.
 */

export type GeocodeHit = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  /** IANA timezone when known, e.g. America/Chicago */
  timeZone?: string;
};

function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** Prefer device timezone; never send coordinates to a third party. */
export async function lookupTimeZone(
  _lat: number,
  _lng: number,
): Promise<string | null> {
  return deviceTimeZone();
}

/**
 * No remote address search — workplace text stays on-device.
 * Callers treat typed address as free text and pin location separately.
 */
export async function searchAddress(_query: string): Promise<GeocodeHit[]> {
  return [];
}

/** Label a pin from coordinates without calling external reverse-geocode APIs. */
export async function reverseAddress(
  lat: number,
  lng: number,
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
