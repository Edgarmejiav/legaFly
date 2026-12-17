import type { CityEntry, TransportMode, TripStop } from '../types';
import { ISO2_TO_NUMERIC, POPULAR_CITIES } from '../data/cities';
import { haversineKm } from './geo';

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function detectModeFromSegment(raw: string): { cleanPlace: string; mode?: TransportMode } {
  const patterns: Array<{ regex: RegExp; mode: TransportMode }> = [
    { regex: /\b(en|por|by|via)\s+(jumbo|747|a380)\b/i, mode: 'plane-jumbo' },
    { regex: /\b(en|por|by|via)\s+(avi[oó]n|vuelo|jet|plane|flight)\b/i, mode: 'plane-jet' },
    { regex: /\b(en|por|by|via)\s+(tren|ave|shinkansen|rail|train)\b/i, mode: 'train' },
    { regex: /\b(en|por|by|via)\s+(coche|auto|carro|car|drive|driving)\b/i, mode: 'car' },
    { regex: /\b(en|por|by|via)\s+(autob[uú]s|bus|coach|colectivo)\b/i, mode: 'bus' },
    { regex: /\b(en|por|by|via)\s+(barco|ferry|crucero|yate|boat|ship|cruise)\b/i, mode: 'boat' },
  ];

  let clean = raw;
  let detected: TransportMode | undefined;
  for (const { regex, mode } of patterns) {
    if (regex.test(clean)) {
      detected = mode;
      clean = clean.replace(regex, '');
    }
  }
  clean = clean
    .replace(/\b(luego|despu[eé]s|then|y|and|hasta|hacia|desde|from|de)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { cleanPlace: clean, mode: detected };
}

function findLocalCity(query: string): CityEntry | null {
  const q = normalize(query);
  if (!q) return null;

  // Exact city name or IATA match first
  const exact = POPULAR_CITIES.find(
    (c) => normalize(c.name) === q || (c.iata && normalize(c.iata) === q)
  );
  if (exact) return exact;

  // Starts-with or contains match
  const partial = POPULAR_CITIES.find(
    (c) => normalize(c.name).includes(q) || q.includes(normalize(c.name))
  );
  return partial ?? null;
}

async function geocodeFallback(query: string): Promise<CityEntry | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&accept-language=es&q=${encodeURIComponent(
      query
    )}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{
      display_name: string;
      lat: string;
      lon: string;
      name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        country?: string;
        country_code?: string;
        state?: string;
      };
    }>;
    const item = data[0];
    if (!item) return null;
    const lat = parseFloat(item.lat);
    const lng = parseFloat(item.lon);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
    const cc = (item.address?.country_code || '').toUpperCase();
    return {
      name:
        item.name ||
        item.address?.city ||
        item.address?.town ||
        item.address?.village ||
        item.display_name.split(',')[0].trim(),
      country: item.address?.country || cc || 'Mundo',
      countryCode: cc.length === 2 ? cc : 'UN',
      countryNumericId: ISO2_TO_NUMERIC[cc] || '',
      region: item.address?.state,
      lat,
      lng,
    };
  } catch {
    return null;
  }
}

/**
 * Parses a natural-language trip sentence in Spanish or English into geocoded TripStop[].
 * Examples:
 *  - "Madrid a París en tren, luego Ámsterdam en coche y Tokio en avión"
 *  - "Lima -> Cusco en bus -> Santiago -> Buenos Aires"
 *  - "London to Paris by train, then Rome by plane"
 */
export async function parseNaturalRoute(input: string): Promise<{
  stops: TripStop[];
  unresolved: string[];
}> {
  const trimmed = input.trim();
  if (!trimmed) return { stops: [], unresolved: [] };

  // Split by arrows, commas, semicolons, " a ", " to ", " luego ", " then ", " y "
  const rawChunks = trimmed
    .split(/\s*(?:->|→|;|,|\bluego\b|\bdespu[eé]s\b|\bthen\b|\ba\b|\bto\b|\by\b|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const stops: TripStop[] = [];
  const unresolved: string[] = [];

  for (const chunk of rawChunks) {
    const { cleanPlace, mode } = detectModeFromSegment(chunk);
    if (!cleanPlace) continue;

    let city = findLocalCity(cleanPlace);
    if (!city) {
      city = await geocodeFallback(cleanPlace);
    }

    if (!city) {
      unresolved.push(cleanPlace);
      continue;
    }

    const prev = stops[stops.length - 1];
    const autoMode: TransportMode = mode
      ? mode
      : prev
        ? haversineKm(prev.lat, prev.lng, city.lat, city.lng) < 350
          ? 'car'
          : haversineKm(prev.lat, prev.lng, city.lat, city.lng) < 900
            ? 'train'
            : 'plane-jet'
        : 'plane-jet';

    stops.push({
      id: `nl-${Date.now()}-${stops.length}-${Math.random().toString(36).slice(2, 5)}`,
      name: city.name,
      country: city.country,
      countryCode: city.countryCode,
      countryNumericId: city.countryNumericId,
      region: city.region,
      lat: city.lat,
      lng: city.lng,
      transportFromPrev: autoMode,
    });
  }

  return { stops, unresolved };
}
