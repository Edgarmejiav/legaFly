import * as THREE from 'three';
import type { DistanceUnit, TransportMode } from '../types';

export const GLOBE_RADIUS = 100;
const DEG2RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;

/**
 * Converts latitude/longitude (degrees) to Three.js spherical Cartesian coordinates
 * aligned with standard Three.js SphereGeometry equirectangular UV mapping.
 */
export function latLngToVector3(lat: number, lng: number, radius = GLOBE_RADIUS): THREE.Vector3 {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lng + 180) * DEG2RAD;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLng = (lng2 - lng1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG2RAD) *
      Math.cos(lat2 * DEG2RAD) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function formatDistance(km: number, unit: DistanceUnit): string {
  const val = unit === 'mi' ? km * 0.621371 : km;
  const rounded = Math.round(val);
  return `${rounded.toLocaleString('es-ES')} ${unit}`;
}

export function formatDistanceShort(km: number, unit: DistanceUnit): string {
  const val = unit === 'mi' ? km * 0.621371 : km;
  const rounded = Math.round(val);
  return `+${rounded.toLocaleString('es-ES')} ${unit}`;
}

/**
 * Spherical linear interpolation between two unit vectors on the sphere.
 */
export function slerpUnit(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  const omega = Math.acos(dot);
  if (omega < 1e-5) {
    return a.clone().lerp(b, t).normalize();
  }
  const sinOmega = Math.sin(omega);
  const w1 = Math.sin((1 - t) * omega) / sinOmega;
  const w2 = Math.sin(t * omega) / sinOmega;
  return new THREE.Vector3(
    a.x * w1 + b.x * w2,
    a.y * w1 + b.y * w2,
    a.z * w1 + b.z * w2
  ).normalize();
}

/**
 * Computes arc elevation above globe surface for a given leg progress t in [0, 1].
 * Flights climb in a smooth parabolic geodesic arc proportional to leg distance;
 * Surface transport hugs the globe cleanly with minimal clearance to avoid z-fighting.
 */
export function getLegAltitude(
  distanceKm: number,
  transport: TransportMode,
  t: number
): number {
  const isAir = transport === 'plane-jet' || transport === 'plane-jumbo';
  const baseClearance = 0.55;
  if (!isAir) {
    // Gentle micro-lift for surface routes so tube never clips into globe
    return baseClearance + Math.sin(Math.PI * t) * 0.35;
  }
  // Flight arc peak scales smoothly with distance (short hops low, intercontinental majestic)
  const peak = Math.min(26, Math.max(3.2, (distanceKm / 10000) * 24));
  return baseClearance + Math.sin(Math.PI * t) * peak;
}

/**
 * Samples N+1 3D points along the leg path.
 * For boat/surface legs, adds a subtle gentle lateral curve if it's a boat route to feel oceanic.
 */
export function sampleLegPoints(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  transport: TransportMode,
  segments = 72
): THREE.Vector3[] {
  const u1 = latLngToVector3(fromLat, fromLng, 1);
  const u2 = latLngToVector3(toLat, toLng, 1);
  const distKm = haversineKm(fromLat, fromLng, toLat, toLng);
  const points: THREE.Vector3[] = [];

  // Subtle organic curve vector perpendicular to great circle for boat routes
  const sideAxis = new THREE.Vector3().crossVectors(u1, u2);
  if (sideAxis.lengthSq() > 1e-6) sideAxis.normalize();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const dir = slerpUnit(u1, u2, t);

    if (transport === 'boat' && sideAxis.lengthSq() > 0.1 && distKm > 80) {
      const bow = Math.sin(Math.PI * t) * Math.min(0.055, (distKm / 5000) * 0.045);
      dir.addScaledVector(sideAxis, bow).normalize();
    }

    const alt = getLegAltitude(distKm, transport, t);
    points.push(dir.multiplyScalar(GLOBE_RADIUS + alt));
  }
  return points;
}

/**
 * Smoothstep / cubic easing helpers for cinematic motion.
 */
export function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutSine(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return -(Math.cos(Math.PI * x) - 1) / 2;
}
