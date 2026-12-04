export type GeocodeHit = {
  id: string;
  label: string;
  lat: number;
  lng: number;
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
  for (const hit of [...photonHits, ...meteoHits]) {
    const key = `${hit.lat.toFixed(4)},${hit.lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
    if (merged.length >= 8) break;
  }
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
  url.searchParams.set("count", "5");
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
  }));
}

/** Best-effort reverse label; falls back to coordinates. */
export async function reverseAddress(
  lat: number,
  lng: number,
): Promise<string | null> {
  try {
    const url = new URL("https://photon.komoot.io/reverse");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const feature = data.features?.[0];
    if (!feature) return null;
    return formatPhotonLabel(feature.properties);
  } catch {
    return null;
  }
}
