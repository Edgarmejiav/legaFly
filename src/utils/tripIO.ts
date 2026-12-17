import type { TransportMode, TripSettings, TripStop } from '../types';
import { haversineKm } from './geo';
import { simplifyCoords } from './routing';

interface LegaFlyGeoJSON {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point' | 'LineString';
      coordinates: number[] | number[][];
    };
    properties?: Record<string, unknown>;
  }>;
  legafly?: {
    version: 1;
    stops: TripStop[];
    settings: TripSettings;
  };
}

/**
 * Exports the entire LegaFly project (stops, transport modes, notes, photos, settings)
 * as a standards-compliant GeoJSON file (.legafly.geojson) that can be re-imported losslessly.
 */
export function buildProjectGeoJSON(stops: TripStop[], settings: TripSettings): Blob {
  const features: LegaFlyGeoJSON['features'] = stops.map((s, idx) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [s.lng, s.lat],
    },
    properties: {
      order: idx + 1,
      name: s.name,
      country: s.country,
      countryCode: s.countryCode,
      dateLabel: s.dateLabel ?? '',
      note: s.note ?? '',
      transportFromPrev: s.transportFromPrev,
    },
  }));

  if (stops.length >= 2) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: stops.map((s) => [s.lng, s.lat]),
      },
      properties: {
        title: settings.title,
      },
    });
  }

  const payload: LegaFlyGeoJSON = {
    type: 'FeatureCollection',
    features,
    legafly: {
      version: 1,
      stops,
      settings,
    },
  };

  return new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/geo+json',
  });
}

function makeStopId(idx: number): string {
  return `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

function inferTransport(lat1: number, lng1: number, lat2: number, lng2: number): TransportMode {
  const d = haversineKm(lat1, lng1, lat2, lng2);
  if (d < 400) return 'car';
  if (d < 950) return 'train';
  return 'plane-jet';
}

/**
 * Turns a dense GPS track ([lat, lng][]) into clean keyframe stops while preserving the
 * full track geometry inside each stop's `roadPath` so the 3D animation traces every turn!
 */
function trackPointsToStops(
  pts: Array<{ lat: number; lng: number; name?: string }>,
  trackName?: string
): TripStop[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    return [
      {
        id: makeStopId(0),
        name: pts[0].name || trackName || 'Inicio',
        country: 'Ruta GPS',
        countryCode: 'UN',
        lat: pts[0].lat,
        lng: pts[0].lng,
        transportFromPrev: 'car',
      },
    ];
  }

  // Pick up to 8 milestone stops evenly along the track while preserving the real track between them
  const targetStops = Math.min(8, Math.max(2, Math.round(pts.length / 25) + 2));
  const indices: number[] = [];
  for (let i = 0; i < targetStops; i++) {
    const idx = Math.round((i / (targetStops - 1)) * (pts.length - 1));
    if (indices[indices.length - 1] !== idx) indices.push(idx);
  }

  const stops: TripStop[] = [];
  for (let k = 0; k < indices.length; k++) {
    const ptIdx = indices[k];
    const pt = pts[ptIdx];
    const prevIdx = k > 0 ? indices[k - 1] : 0;
    const segmentCoords: Array<[number, number]> | undefined =
      k > 0
        ? simplifyCoords(
            pts.slice(prevIdx, ptIdx + 1).map((p) => [p.lat, p.lng]),
            72
          )
        : undefined;

    const label =
      pt.name ||
      (k === 0
        ? trackName
          ? `${trackName} (Inicio)`
          : 'Inicio'
        : k === indices.length - 1
          ? 'Destino'
          : `Punto ${k}`);

    stops.push({
      id: makeStopId(k),
      name: label,
      country: 'Ruta importada',
      countryCode: 'UN',
      lat: pt.lat,
      lng: pt.lng,
      transportFromPrev:
        k === 0
          ? 'car'
          : inferTransport(pts[prevIdx].lat, pts[prevIdx].lng, pt.lat, pt.lng),
      roadPath: segmentCoords,
    });
  }

  return stops;
}

function parseGpx(xmlText: string): { stops: TripStop[]; title?: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const title =
    doc.querySelector('metadata > name, trk > name, rte > name')?.textContent?.trim() ||
    undefined;

  // Prefer explicit waypoints if >= 2 exist
  const wpts = Array.from(doc.querySelectorAll('wpt'));
  if (wpts.length >= 2) {
    const stops: TripStop[] = [];
    wpts.slice(0, 30).forEach((el, idx) => {
      const lat = parseFloat(el.getAttribute('lat') || '');
      const lng = parseFloat(el.getAttribute('lon') || '');
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;
      const name = el.querySelector('name')?.textContent?.trim() || `Parada ${idx + 1}`;
      const desc = el.querySelector('desc, cmt')?.textContent?.trim();
      const prev = stops[stops.length - 1];
      stops.push({
        id: makeStopId(idx),
        name,
        country: 'GPX',
        countryCode: 'UN',
        lat,
        lng,
        note: desc ? desc.slice(0, 80) : undefined,
        transportFromPrev: prev ? inferTransport(prev.lat, prev.lng, lat, lng) : 'car',
      });
    });
    if (stops.length >= 2) return { stops, title };
  }

  // Otherwise parse track points (<trkpt>) or route points (<rtept>)
  const trkpts = Array.from(doc.querySelectorAll('trkpt, rtept'))
    .map((el) => ({
      lat: parseFloat(el.getAttribute('lat') || ''),
      lng: parseFloat(el.getAttribute('lon') || ''),
      name: el.querySelector('name')?.textContent?.trim(),
    }))
    .filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng));

  return { stops: trackPointsToStops(trkpts, title), title };
}

function parseKml(xmlText: string): { stops: TripStop[]; title?: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const title =
    doc.querySelector('Document > name, Folder > name')?.textContent?.trim() || undefined;

  const pointStops: TripStop[] = [];
  const placemarks = Array.from(doc.querySelectorAll('Placemark'));
  for (const pm of placemarks) {
    const ptCoordText = pm.querySelector('Point > coordinates')?.textContent?.trim();
    if (!ptCoordText) continue;
    const [lngStr, latStr] = ptCoordText.split(',');
    const lng = parseFloat(lngStr);
    const lat = parseFloat(latStr);
    if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
    const name = pm.querySelector('name')?.textContent?.trim() || `Lugar ${pointStops.length + 1}`;
    const desc = pm.querySelector('description')?.textContent?.replace(/<[^>]+>/g, '').trim();
    const prev = pointStops[pointStops.length - 1];
    pointStops.push({
      id: makeStopId(pointStops.length),
      name,
      country: 'KML',
      countryCode: 'UN',
      lat,
      lng,
      note: desc ? desc.slice(0, 80) : undefined,
      transportFromPrev: prev ? inferTransport(prev.lat, prev.lng, lat, lng) : 'plane-jet',
    });
  }

  if (pointStops.length >= 2) {
    return { stops: pointStops.slice(0, 35), title };
  }

  // Fallback: LineString coordinates
  const lineText = doc.querySelector('LineString > coordinates')?.textContent?.trim();
  if (lineText) {
    const pts = lineText
      .split(/\s+/)
      .map((token) => {
        const [lngStr, latStr] = token.split(',');
        return { lat: parseFloat(latStr), lng: parseFloat(lngStr) };
      })
      .filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng));
    return { stops: trackPointsToStops(pts, title), title };
  }

  return { stops: pointStops, title };
}

/**
 * Imports a LegaFly project (.legafly.json / .geojson), standard GeoJSON, GPX, or KML file.
 */
export async function importTripFromFile(file: File): Promise<{
  stops: TripStop[];
  settings?: Partial<TripSettings>;
  title?: string;
}> {
  const text = await file.text();
  const ext = file.name.toLowerCase();

  if (ext.endsWith('.gpx') || text.trim().startsWith('<?xml') && text.includes('<gpx')) {
    const res = parseGpx(text);
    if (res.stops.length === 0) throw new Error('No se encontraron puntos válidos en el archivo GPX.');
    return res;
  }

  if (ext.endsWith('.kml') || text.includes('<kml')) {
    const res = parseKml(text);
    if (res.stops.length === 0) throw new Error('No se encontraron lugares válidos en el archivo KML.');
    return res;
  }

  // JSON / GeoJSON / LegaFly export
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Formato de archivo no compatible. Usa .json, .geojson, .gpx o .kml.');
  }

  const obj = parsed as Partial<LegaFlyGeoJSON> & {
    stops?: TripStop[];
    settings?: Partial<TripSettings>;
  };

  // Native LegaFly bundle
  if (obj.legafly && Array.isArray(obj.legafly.stops) && obj.legafly.stops.length > 0) {
    return {
      stops: obj.legafly.stops,
      settings: obj.legafly.settings,
      title: obj.legafly.settings?.title,
    };
  }

  if (Array.isArray(obj.stops) && obj.stops.length > 0) {
    return {
      stops: obj.stops,
      settings: obj.settings,
      title: obj.settings?.title,
    };
  }

  // Plain GeoJSON FeatureCollection
  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    const pointStops: TripStop[] = [];
    for (const feat of obj.features) {
      if (feat.geometry?.type === 'Point' && Array.isArray(feat.geometry.coordinates)) {
        const [lng, lat] = feat.geometry.coordinates as number[];
        if (typeof lat !== 'number' || typeof lng !== 'number') continue;
        const props = (feat.properties || {}) as Record<string, string>;
        const prev = pointStops[pointStops.length - 1];
        pointStops.push({
          id: makeStopId(pointStops.length),
          name: props.name || props.title || `Parada ${pointStops.length + 1}`,
          country: props.country || 'GeoJSON',
          countryCode: props.countryCode || 'UN',
          lat,
          lng,
          dateLabel: props.dateLabel || undefined,
          note: props.note || undefined,
          transportFromPrev:
            (props.transportFromPrev as TransportMode) ||
            (prev ? inferTransport(prev.lat, prev.lng, lat, lng) : 'plane-jet'),
        });
      }
    }
    if (pointStops.length >= 2) return { stops: pointStops };

    const lineFeat = obj.features.find((f) => f.geometry?.type === 'LineString');
    if (lineFeat && Array.isArray(lineFeat.geometry.coordinates)) {
      const coords = (lineFeat.geometry.coordinates as number[][])
        .filter((c) => c.length >= 2)
        .map(([lng, lat]) => ({ lat, lng }));
      const stops = trackPointsToStops(coords, (lineFeat.properties?.title as string) || undefined);
      if (stops.length > 0) return { stops };
    }
  }

  throw new Error('No se encontraron paradas válidas en este archivo.');
}
