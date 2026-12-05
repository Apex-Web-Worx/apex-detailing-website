export type GeocodeHit = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  /** IANA timezone when known, e.g. America/Chicago */
  timeZone?: string;
};

type PhotonFeature = {
  properties?: {
    osm_id?: number | string;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
    postcode?: string;
  };
  geometry?: {
    coordinates?: [number, number];
  };
};

type OpenMeteoResult = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  timezone?: string;
};

function formatPhotonLabel(props: PhotonFeature["properties"]): string {
  if (!props) return "Place";
  const parts = [
    [props.housenumber, props.street].filter(Boolean).join(" "),
    props.name && props.name !== props.street ? props.name : "",
    props.city || props.town || props.village,
    props.state,
    props.country,
  ].filter(Boolean);
  return parts.join(", ") || props.name || "Place";
}

/** Resolve IANA timezone for coordinates (Open-Meteo). */
export async function lookupTimeZone(
  lat: number,
  lng: number,
): Promise<string | null> {
  try {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(lat));
    url.searchParams.set("longitude", String(lng));
    url.searchParams.set("current", "temperature_2m");
    url.searchParams.set("timezone", "auto");
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const data = (await res.json()) as { timezone?: string };
    return data.timezone || null;
  } catch {
    return null;
  }
}

/** Search address, city, or workplace via Photon (Komoot) + Open-Meteo. */
export async function searchAddress(query: string): Promise<GeocodeHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const [photonHits, meteoHits] = await Promise.all([
    searchPhoton(q).catch(() => [] as GeocodeHit[]),
    searchOpenMeteo(q).catch(() => [] as GeocodeHit[]),
  ]);

  const seen = new Set<string>();
  const merged: GeocodeHit[] = [];
  for (const hit of [...meteoHits, ...photonHits]) {
    const key = `${hit.lat.toFixed(4)},${hit.lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
    if (merged.length >= 8) break;
  }

  // Fill missing timezones for top results
  await Promise.all(
    merged.slice(0, 6).map(async (hit, i) => {
      if (hit.timeZone) return;
      const tz = await lookupTimeZone(hit.lat, hit.lng);
      if (tz) merged[i] = { ...hit, timeZone: tz };
    }),
  );

  return merged;
}

async function searchPhoton(query: string): Promise<GeocodeHit[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "6");
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error("Address search failed");
  const data = (await res.json()) as { features?: PhotonFeature[] };
  return (data.features ?? [])
    .map((f, i) => {
      const coords = f.geometry?.coordinates;
      if (!coords) return null;
      const [lng, lat] = coords;
      return {
        id: `ph_${f.properties?.osm_id ?? i}`,
        label: formatPhotonLabel(f.properties),
        lat,
        lng,
      } satisfies GeocodeHit;
    })
    .filter((x): x is GeocodeHit => Boolean(x));
}

async function searchOpenMeteo(query: string): Promise<GeocodeHit[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", query);
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error("City search failed");
  const data = (await res.json()) as { results?: OpenMeteoResult[] };
  return (data.results ?? []).map((r) => ({
    id: `om_${r.id}`,
    label: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
    lat: r.latitude,
    lng: r.longitude,
    timeZone: r.timezone,
  }));
}

/** Best-effort reverse label; falls back to coordinates. */
export async function reverseAddress(
  lat: number,
  lng: number,
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  try {
    const url = new URL("https://photon.komoot.io/reverse");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    const res = await fetch(url.toString());
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const feature = data.features?.[0];
    if (!feature) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    return formatPhotonLabel(feature.properties);
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}
