export type Workplace = {
  name: string;
  /** Human address / city used to set lat/lng */
  address?: string;
  lat: number;
  lng: number;
  /** Geofence radius in meters */
  radiusMeters: number;
  /** IANA timezone for night/weekend splits and clock pickers */
  timeZone?: string;
};

export type GeoFix = {
  lat: number;
  lng: number;
  accuracyMeters: number;
  timestamp: number;
};

/** Haversine distance in meters. */
export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isInsideWorkplace(
  fix: { lat: number; lng: number; accuracyMeters?: number },
  workplace: Workplace,
): boolean {
  const dist = distanceMeters(fix, workplace);
  // Expand the fence slightly by GPS accuracy (capped) so clock-in is forgiving.
  const cushion = Math.min(fix.accuracyMeters ?? 0, 40);
  return dist <= workplace.radiusMeters + cushion;
}

export function readCurrentPosition(
  options: PositionOptions = {
    enableHighAccuracy: true,
    timeout: 20_000,
    maximumAge: 5_000,
  },
): Promise<GeoFix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not available on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
      },
      (err) => reject(new Error(err.message || "Could not read location.")),
      options,
    );
  });
}
