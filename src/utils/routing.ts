import * as THREE from 'three';
import type { TransportMode } from '../types';
import { GLOBE_RADIUS, getLegAltitude, haversineKm, latLngToVector3, slerpUnit } from './geo';

const roadRouteCache = new Map<string, Array<[number, number]> | null>();
const inflightRequests = new Map<string, Promise<Array<[number, number]> | null>>();

export function isGroundTransport(mode: TransportMode): boolean {
  return mode === 'car' || mode === 'bus' || mode === 'train';
}

function cacheKey(fromLat: number, fromLng: number, toLat: number, toLng: number): string {
  return `${fromLat.toFixed(3)},${fromLng.toFixed(3)}->${toLat.toFixed(3)},${toLng.toFixed(3)}`;
}

/**
 * Downsamples a dense lat/lng coordinate list while preserving start, end, and route curvature.
 */
export function simplifyCoords(
  coords: Array<[number, number]>,
  maxPoints = 90
): Array<[number, number]> {
  if (coords.length <= maxPoints) return coords;
  const out: Array<[number, number]> = [coords[0]];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

/**
 * Fetches a real driving/ground corridor between two coordinates using the public OSRM API
 * (no API key required). Returns [lat, lng][] or null on ocean crossings / timeout / error.
 */
export async function fetchRealRoadPath(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<Array<[number, number]> | null> {
  const straightKm = haversineKm(fromLat, fromLng, toLat, toLng);
  // Skip OSRM for very short or intercontinental distances
  if (straightKm < 5 || straightKm > 3800) return null;

  const key = cacheKey(fromLat, fromLng, toLat, toLng);
  if (roadRouteCache.has(key)) {
    return roadRouteCache.get(key) ?? null;
  }
  if (inflightRequests.has(key)) {
    return inflightRequests.get(key)!;
  }

  const req = (async (): Promise<Array<[number, number]> | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${fromLng.toFixed(
        5
      )},${fromLat.toFixed(5)};${toLng.toFixed(5)},${toLat.toFixed(
        5
      )}?overview=simplified&geometries=geojson`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const route = data.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;
      if (data.code !== 'Ok' || !rawCoords || rawCoords.length < 2) {
        roadRouteCache.set(key, null);
        return null;
      }

      // Reject obviously absurd ferry/detour anomalies (> 2.8x straight distance for long legs)
      const roadKm = (route.distance ?? 0) / 1000;
      if (straightKm > 250 && roadKm > straightKm * 2.8) {
        roadRouteCache.set(key, null);
        return null;
      }

      // Convert GeoJSON [lng, lat] -> [lat, lng] and ensure exact endpoints
      const latLngs: Array<[number, number]> = rawCoords.map(([lng, lat]) => [lat, lng]);
      latLngs[0] = [fromLat, fromLng];
      latLngs[latLngs.length - 1] = [toLat, toLng];
      const simplified = simplifyCoords(latLngs, 84);
      roadRouteCache.set(key, simplified);
      return simplified;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, req);
  return req;
}

/**
 * Evaluates a point and unit direction along a leg (supporting real OSRM/GPX roadPath when available,
 * or smooth spherical slerp + parabolic flight altitude otherwise).
 */
export function evaluateLegPosition(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  distanceKm: number,
  transport: TransportMode,
  t: number,
  roadPath?: Array<[number, number]>
): { position: THREE.Vector3; unitDir: THREE.Vector3 } {
  const clampedT = THREE.MathUtils.clamp(t, 0, 1);

  if (roadPath && roadPath.length >= 2 && isGroundTransport(transport)) {
    // Arc-length-like uniform indexing along simplified roadPath
    const maxIdx = roadPath.length - 1;
    const fIdx = clampedT * maxIdx;
    const i0 = Math.min(maxIdx, Math.floor(fIdx));
    const i1 = Math.min(maxIdx, i0 + 1);
    const localT = fIdx - i0;

    const u0 = latLngToVector3(roadPath[i0][0], roadPath[i0][1], 1);
    const u1 = latLngToVector3(roadPath[i1][0], roadPath[i1][1], 1);
    const unitDir = slerpUnit(u0, u1, localT);
    const alt = 0.55;
    return {
      unitDir,
      position: unitDir.clone().multiplyScalar(GLOBE_RADIUS + alt),
    };
  }

  const u1 = latLngToVector3(fromLat, fromLng, 1);
  const u2 = latLngToVector3(toLat, toLng, 1);
  const dir = slerpUnit(u1, u2, clampedT);

  if (transport === 'boat' && distanceKm > 80) {
    const sideAxis = new THREE.Vector3().crossVectors(u1, u2);
    if (sideAxis.lengthSq() > 1e-6) {
      sideAxis.normalize();
      const bow = Math.sin(Math.PI * clampedT) * Math.min(0.055, (distanceKm / 5000) * 0.045);
      dir.addScaledVector(sideAxis, bow).normalize();
    }
  }

  const alt = getLegAltitude(distanceKm, transport, clampedT);
  return {
    unitDir: dir,
    position: dir.clone().multiplyScalar(GLOBE_RADIUS + alt),
  };
}

/**
 * Samples 3D points along a leg for TubeGeometry, honoring real roadPath when present.
 */
export function sampleLeg3DPoints(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  transport: TransportMode,
  roadPath?: Array<[number, number]>,
  segments = 76
): THREE.Vector3[] {
  const distKm = haversineKm(fromLat, fromLng, toLat, toLng);
  const count = roadPath && roadPath.length >= 2 && isGroundTransport(transport)
    ? Math.max(segments, Math.min(120, roadPath.length * 2))
    : segments;

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    pts.push(
      evaluateLegPosition(fromLat, fromLng, toLat, toLng, distKm, transport, t, roadPath).position
    );
  }
  return pts;
}

/**
 * Computes total polyline distance in km for a roadPath.
 */
export function computePathDistanceKm(coords: Array<[number, number]>): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return total;
}
