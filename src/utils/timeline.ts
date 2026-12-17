import * as THREE from 'three';
import type { LegMetrics, TripSettings, TripStop } from '../types';
import {
  GLOBE_RADIUS,
  easeInOutCubic,
  easeInOutSine,
  easeOutCubic,
  getLegAltitude,
  haversineKm,
  latLngToVector3,
  slerpUnit,
} from './geo';

export interface TripTimeline {
  legs: LegMetrics[];
  stopCameraDistances: number[]; // smooth continuous camera distance knot at each stop
  introDuration: number;
  outroDuration: number;
  totalDuration: number;
  totalDistanceKm: number;
  uniqueCountries: Array<{ code: string; name: string; numericId?: string }>;
}

export interface PlaybackFrameState {
  time: number;
  progress: number; // 0..1
  phase: 'intro' | 'travel' | 'dwell' | 'outro';
  activeLegIndex: number; // -1 during intro
  legTravelProgress: number; // 0..1 within active leg
  legDwellProgress: number; // 0..1 within stop dwell
  cumulativeDistanceKm: number;
  activeLegDistanceKm: number;
  activeStop: TripStop | null;
  destinationStop: TripStop | null;
  visitedStopCount: number; // how many stops have been reached (1-indexed)
  visitedCountryIds: string[]; // numeric IDs for highlighting
  vehiclePosition: THREE.Vector3 | null;
  vehicleTangent: THREE.Vector3 | null;
  vehicleUp: THREE.Vector3 | null;
  vehicleTransport: TripStop['transportFromPrev'] | null;
  cameraPosition: THREE.Vector3;
  cameraLookAt: THREE.Vector3;
  cameraUp: THREE.Vector3;
  outroOpacity: number; // 0..1 for summary outro card
  stopPhotoOpacity: number; // 0..1 when dwelling on a stop with photo
  legProgresses: number[]; // per-leg drawn fraction 0..1
}

/**
 * Computes comfortable, never-cramped mid-leg camera distance from Earth's center.
 * Floor is kept comfortably high (~192-210) so short hops stay spacious and scenic,
 * never diving aggressively into the surface.
 */
function computeLegPeakCameraDistance(
  legDistanceKm: number,
  aspectRatio: TripSettings['aspectRatio']
): number {
  const portraitBoost =
    aspectRatio === '9:16' ? 1.16 : aspectRatio === '4:5' ? 1.06 : 1.0;
  const base = THREE.MathUtils.clamp(196 + (legDistanceKm / 10000) * 105, 196, 295);
  return base * portraitBoost;
}

/**
 * Computes the gentle arrival/stop camera distance for a given stop,
 * blending incoming and outgoing leg scales so zoom NEVER jerks between legs.
 */
function computeStopCameraDistances(
  legs: LegMetrics[],
  stopCount: number,
  aspectRatio: TripSettings['aspectRatio']
): number[] {
  const portraitBoost =
    aspectRatio === '9:16' ? 1.12 : aspectRatio === '4:5' ? 1.04 : 1.0;
  const minStopDist = 184 * portraitBoost; // Always keeps comfortable regional perspective!
  const maxStopDist = 232 * portraitBoost;

  const result: number[] = [];
  for (let i = 0; i < stopCount; i++) {
    const prevLeg = i > 0 ? legs[i - 1] : null;
    const nextLeg = i < legs.length ? legs[i] : null;

    const prevDist = prevLeg
      ? computeLegPeakCameraDistance(prevLeg.distanceKm, aspectRatio) * 0.9
      : null;
    const nextDist = nextLeg
      ? computeLegPeakCameraDistance(nextLeg.distanceKm, aspectRatio) * 0.9
      : null;

    let knot = minStopDist;
    if (prevDist !== null && nextDist !== null) {
      knot = (prevDist + nextDist) * 0.5;
    } else if (prevDist !== null) {
      knot = prevDist;
    } else if (nextDist !== null) {
      knot = nextDist;
    }
    result.push(THREE.MathUtils.clamp(knot, minStopDist, maxStopDist));
  }
  return result;
}

export function buildTripTimeline(stops: TripStop[], settings: TripSettings): TripTimeline {
  const pace = Math.max(0.4, settings.pace || 1);
  const introDuration = settings.introSpin
    ? 2.1 / Math.pow(pace, 0.5)
    : 0.65 / Math.pow(pace, 0.5);
  const outroDuration = settings.outroSummary ? 3.0 : 1.0;

  const legs: LegMetrics[] = [];
  let cursor = introDuration;
  let totalDistanceKm = 0;

  for (let i = 1; i < stops.length; i++) {
    const fromStop = stops[i - 1];
    const toStop = stops[i];
    const dist = haversineKm(fromStop.lat, fromStop.lng, toStop.lat, toStop.lng);
    totalDistanceKm += dist;

    // Smooth pacing proportional to distance
    const baseTravel = THREE.MathUtils.clamp(1.75 + (dist / 10000) * 1.75, 1.7, 3.5);
    const travelDur = baseTravel / pace;
    // Brief, crisp dwell (longer only when a photo card is attached) so motion flows continuously
    const hasPhoto = Boolean(toStop.photoUrl);
    const dwellDur = (hasPhoto ? 1.45 : 0.45) / Math.pow(pace, 0.65);

    const startTime = cursor;
    const endTime = startTime + travelDur;
    const dwellEndTime = endTime + dwellDur;

    legs.push({
      fromStop,
      toStop,
      distanceKm: dist,
      transport: toStop.transportFromPrev,
      startTime,
      endTime,
      dwellEndTime,
    });

    cursor = dwellEndTime;
  }

  const totalDuration = Math.max(2.5, cursor + outroDuration);
  const stopCameraDistances = computeStopCameraDistances(
    legs,
    stops.length,
    settings.aspectRatio
  );

  const countryMap = new Map<string, { code: string; name: string; numericId?: string }>();
  for (const s of stops) {
    if (!countryMap.has(s.countryCode)) {
      countryMap.set(s.countryCode, {
        code: s.countryCode,
        name: s.country,
        numericId: s.countryNumericId,
      });
    }
  }

  return {
    legs,
    stopCameraDistances,
    introDuration,
    outroDuration,
    totalDuration,
    totalDistanceKm,
    uniqueCountries: Array.from(countryMap.values()),
  };
}

/**
 * Computes C1-continuous camera framing for a target unit vector on the globe.
 * Notice: strictly deterministic function of (targetUnit, distanceFromCenter, cameraMode)
 * with zero per-phase sudden offsets, guaranteeing buttery-smooth transitions across stops!
 */
function computeCameraForTarget(
  targetUnit: THREE.Vector3,
  distanceFromCenter: number,
  cameraMode: TripSettings['cameraMode']
): { position: THREE.Vector3; lookAt: THREE.Vector3; up: THREE.Vector3 } {
  const surfacePoint = targetUnit.clone().multiplyScalar(GLOBE_RADIUS);
  const north = new THREE.Vector3(0, 1, 0);

  const east = new THREE.Vector3().crossVectors(north, targetUnit);
  if (east.lengthSq() < 1e-4) {
    east.set(1, 0, 0);
  } else {
    east.normalize();
  }
  const localNorth = new THREE.Vector3().crossVectors(targetUnit, east).normalize();

  if (cameraMode === 'top-down') {
    const position = targetUnit.clone().multiplyScalar(distanceFromCenter);
    return {
      position,
      lookAt: new THREE.Vector3(0, 0, 0),
      up: localNorth,
    };
  }

  // Gentle cinematic horizon tilt that scales smoothly with altitude
  const altitude = Math.max(40, distanceFromCenter - GLOBE_RADIUS);
  const southTilt = THREE.MathUtils.clamp(0.15 + (altitude / 280) * 0.09, 0.14, 0.25);
  const camDir = targetUnit
    .clone()
    .addScaledVector(localNorth, -southTilt)
    .normalize();

  const position = camDir.multiplyScalar(distanceFromCenter);
  const lookAt = surfacePoint.clone().lerp(new THREE.Vector3(0, 0, 0), 0.36);

  return {
    position,
    lookAt,
    up: north.clone(),
  };
}

/**
 * Pure deterministic evaluator for ANY timestamp t in [0, totalDuration].
 * Camera position and zoom are strictly continuous across every intro/travel/dwell/outro boundary.
 */
export function evaluateTripAtTime(
  stops: TripStop[],
  timeline: TripTimeline,
  settings: TripSettings,
  rawTime: number
): PlaybackFrameState {
  const time = THREE.MathUtils.clamp(rawTime, 0, timeline.totalDuration);
  const progress = timeline.totalDuration > 0 ? time / timeline.totalDuration : 0;

  if (stops.length === 0) {
    const fallbackDir = latLngToVector3(25, 10, 1);
    const cam = computeCameraForTarget(fallbackDir, 265, settings.cameraMode);
    return {
      time,
      progress,
      phase: 'intro',
      activeLegIndex: -1,
      legTravelProgress: 0,
      legDwellProgress: 0,
      cumulativeDistanceKm: 0,
      activeLegDistanceKm: 0,
      activeStop: null,
      destinationStop: null,
      visitedStopCount: 0,
      visitedCountryIds: [],
      vehiclePosition: null,
      vehicleTangent: null,
      vehicleUp: null,
      vehicleTransport: null,
      cameraPosition: cam.position,
      cameraLookAt: cam.lookAt,
      cameraUp: cam.up,
      outroOpacity: 0,
      stopPhotoOpacity: 0,
      legProgresses: [],
    };
  }

  const firstStop = stops[0];
  const firstUnit = latLngToVector3(firstStop.lat, firstStop.lng, 1);
  const firstStopDist = timeline.stopCameraDistances[0] ?? 210;

  if (stops.length === 1 || timeline.legs.length === 0) {
    const cam = computeCameraForTarget(firstUnit, firstStopDist, settings.cameraMode);
    return {
      time,
      progress,
      phase: 'dwell',
      activeLegIndex: -1,
      legTravelProgress: 0,
      legDwellProgress: 1,
      cumulativeDistanceKm: 0,
      activeLegDistanceKm: 0,
      activeStop: firstStop,
      destinationStop: null,
      visitedStopCount: 1,
      visitedCountryIds: firstStop.countryNumericId ? [firstStop.countryNumericId] : [],
      vehiclePosition: null,
      vehicleTangent: null,
      vehicleUp: null,
      vehicleTransport: null,
      cameraPosition: cam.position,
      cameraLookAt: cam.lookAt,
      cameraUp: cam.up,
      outroOpacity: 0,
      stopPhotoOpacity: firstStop.photoUrl ? 1 : 0,
      legProgresses: [],
    };
  }

  const legProgresses = timeline.legs.map(() => 0);

  // 1. INTRO PHASE — lands cleanly on (firstUnit, firstStopDist) at t = introDuration
  if (time < timeline.introDuration) {
    const introT = easeOutCubic(time / timeline.introDuration);

    let camTargetUnit = firstUnit.clone();
    let camDist = THREE.MathUtils.lerp(285, firstStopDist, introT);

    if (settings.introSpin) {
      const startLng = firstStop.lng - 75 * (1 - introT);
      const startLat = THREE.MathUtils.lerp(18, firstStop.lat, introT);
      camTargetUnit = latLngToVector3(startLat, startLng, 1);
      camDist = THREE.MathUtils.lerp(315, firstStopDist, introT);
    }

    const cam = computeCameraForTarget(camTargetUnit, camDist, settings.cameraMode);
    return {
      time,
      progress,
      phase: 'intro',
      activeLegIndex: -1,
      legTravelProgress: 0,
      legDwellProgress: 0,
      cumulativeDistanceKm: 0,
      activeLegDistanceKm: 0,
      activeStop: firstStop,
      destinationStop: null,
      visitedStopCount: 1,
      visitedCountryIds: firstStop.countryNumericId ? [firstStop.countryNumericId] : [],
      vehiclePosition: null,
      vehicleTangent: null,
      vehicleUp: null,
      vehicleTransport: null,
      cameraPosition: cam.position,
      cameraLookAt: cam.lookAt,
      cameraUp: cam.up,
      outroOpacity: 0,
      stopPhotoOpacity: firstStop.photoUrl && introT > 0.6 ? (introT - 0.6) / 0.4 : 0,
      legProgresses,
    };
  }

  // 2. TRAVEL & DWELL PHASES
  let cumulativeBefore = 0;
  const visitedIds = new Set<string>();
  if (firstStop.countryNumericId) visitedIds.add(firstStop.countryNumericId);

  for (let i = 0; i < timeline.legs.length; i++) {
    const leg = timeline.legs[i];
    if (time < leg.dwellEndTime) {
      for (let k = 0; k < i; k++) {
        legProgresses[k] = 1;
      }

      const u1 = latLngToVector3(leg.fromStop.lat, leg.fromStop.lng, 1);
      const u2 = latLngToVector3(leg.toStop.lat, leg.toStop.lng, 1);

      const startDist = timeline.stopCameraDistances[i] ?? 205;
      const endDist = timeline.stopCameraDistances[i + 1] ?? 205;
      const peakDist = computeLegPeakCameraDistance(leg.distanceKm, settings.aspectRatio);
      // Gentle breathing arc lift in camera zoom (subtle, never jarring!)
      const extraLift = Math.max(0, peakDist - Math.max(startDist, endDist));

      if (time < leg.endTime) {
        // Actively traveling along leg i
        const rawT = (time - leg.startTime) / Math.max(0.001, leg.endTime - leg.startTime);
        const easedT = easeInOutSine(rawT);
        legProgresses[i] = easedT;

        const dir = slerpUnit(u1, u2, easedT);
        const alt = getLegAltitude(leg.distanceKm, leg.transport, easedT);
        const vehiclePos = dir.clone().multiplyScalar(GLOBE_RADIUS + alt);

        // Smooth tangent along 3D arc
        const dt = 0.008;
        const tNext = Math.min(1, easedT + dt);
        const tPrev = Math.max(0, easedT - dt);
        const pPrev = slerpUnit(u1, u2, tPrev).multiplyScalar(
          GLOBE_RADIUS + getLegAltitude(leg.distanceKm, leg.transport, tPrev)
        );
        const pNext = slerpUnit(u1, u2, tNext).multiplyScalar(
          GLOBE_RADIUS + getLegAltitude(leg.distanceKm, leg.transport, tNext)
        );
        const tangent = pNext.sub(pPrev).normalize();

        // Strictly continuous zoom curve: starts at startDist, breathes smoothly over peak, lands gently at endDist
        const baseZoom = THREE.MathUtils.lerp(startDist, endDist, easeInOutCubic(rawT));
        const breathe = Math.pow(Math.sin(Math.PI * rawT), 1.4) * extraLift;
        const camDist = baseZoom + breathe;

        // Strictly continuous camera target from u1 (t=0) to u2 (t=1)
        const cam = computeCameraForTarget(dir, camDist, settings.cameraMode);

        // Highlight destination country smoothly right as we approach
        if (easedT > 0.9 && leg.toStop.countryNumericId) {
          visitedIds.add(leg.toStop.countryNumericId);
        }

        return {
          time,
          progress,
          phase: 'travel',
          activeLegIndex: i,
          legTravelProgress: easedT,
          legDwellProgress: 0,
          cumulativeDistanceKm: cumulativeBefore + leg.distanceKm * easedT,
          activeLegDistanceKm: leg.distanceKm,
          activeStop: easedT > 0.65 ? leg.toStop : leg.fromStop,
          destinationStop: leg.toStop,
          visitedStopCount: i + 1 + (easedT > 0.94 ? 1 : 0),
          visitedCountryIds: Array.from(visitedIds),
          vehiclePosition: vehiclePos,
          vehicleTangent: tangent,
          vehicleUp: dir.clone(),
          vehicleTransport: leg.transport,
          cameraPosition: cam.position,
          cameraLookAt: cam.lookAt,
          cameraUp: cam.up,
          outroOpacity: 0,
          stopPhotoOpacity: 0,
          legProgresses,
        };
      } else {
        // Dwelling smoothly at leg.toStop (anchored continuously at u2 and endDist — zero zoom slam!)
        legProgresses[i] = 1;
        if (leg.toStop.countryNumericId) visitedIds.add(leg.toStop.countryNumericId);

        const dwellT =
          (time - leg.endTime) / Math.max(0.001, leg.dwellEndTime - leg.endTime);

        // Ultra-subtle breathing drift (~2 units) during dwell so the frame feels alive, returning exactly to endDist at dwellT=1
        const microBreath = Math.sin(Math.PI * dwellT) * 2.5;
        const camDist = endDist - microBreath;
        const cam = computeCameraForTarget(u2, camDist, settings.cameraMode);

        // Photo card fades in and out cleanly during dwell
        let photoOpacity = 0;
        if (leg.toStop.photoUrl) {
          if (dwellT < 0.2) photoOpacity = dwellT / 0.2;
          else if (dwellT > 0.82) photoOpacity = (1 - dwellT) / 0.18;
          else photoOpacity = 1;
        }

        // Keep vehicle resting cleanly at arrival orientation
        const pPrev = slerpUnit(u1, u2, 0.985).multiplyScalar(
          GLOBE_RADIUS + getLegAltitude(leg.distanceKm, leg.transport, 0.985)
        );
        const pEnd = u2
          .clone()
          .multiplyScalar(GLOBE_RADIUS + getLegAltitude(leg.distanceKm, leg.transport, 1));
        const tangent = pEnd.clone().sub(pPrev).normalize();

        return {
          time,
          progress,
          phase: 'dwell',
          activeLegIndex: i,
          legTravelProgress: 1,
          legDwellProgress: dwellT,
          cumulativeDistanceKm: cumulativeBefore + leg.distanceKm,
          activeLegDistanceKm: leg.distanceKm,
          activeStop: leg.toStop,
          destinationStop: leg.toStop,
          visitedStopCount: i + 2,
          visitedCountryIds: Array.from(visitedIds),
          vehiclePosition: pEnd,
          vehicleTangent: tangent,
          vehicleUp: u2.clone(),
          vehicleTransport: leg.transport,
          cameraPosition: cam.position,
          cameraLookAt: cam.lookAt,
          cameraUp: cam.up,
          outroOpacity: 0,
          stopPhotoOpacity: photoOpacity,
          legProgresses,
        };
      }
    }

    cumulativeBefore += leg.distanceKm;
    if (leg.toStop.countryNumericId) visitedIds.add(leg.toStop.countryNumericId);
    legProgresses[i] = 1;
  }

  // 3. OUTRO PHASE — starts continuously at (lastUnit, lastStopDist) and pulls back smoothly
  const lastLeg = timeline.legs[timeline.legs.length - 1];
  const outroStart = lastLeg.dwellEndTime;
  const outroT = THREE.MathUtils.clamp(
    (time - outroStart) / Math.max(0.001, timeline.outroDuration),
    0,
    1
  );
  const easedOutro = easeInOutCubic(outroT);

  const lastUnit = latLngToVector3(lastLeg.toStop.lat, lastLeg.toStop.lng, 1);
  const lastStopDist =
    timeline.stopCameraDistances[timeline.stopCameraDistances.length - 1] ?? 210;

  const centroid = new THREE.Vector3();
  for (const s of stops) {
    centroid.add(latLngToVector3(s.lat, s.lng, 1));
  }
  if (centroid.lengthSq() < 1e-4) centroid.copy(lastUnit);
  else centroid.normalize();

  const overviewDir = slerpUnit(lastUnit, centroid, easedOutro);
  const endZoom = settings.aspectRatio === '9:16' ? 320 : 280;
  const camDist = THREE.MathUtils.lerp(lastStopDist, endZoom, easedOutro);
  const cam = computeCameraForTarget(overviewDir, camDist, settings.cameraMode);

  const outroOpacity = settings.outroSummary
    ? THREE.MathUtils.clamp((outroT - 0.18) / 0.32, 0, 1)
    : 0;

  return {
    time,
    progress,
    phase: 'outro',
    activeLegIndex: timeline.legs.length - 1,
    legTravelProgress: 1,
    legDwellProgress: 1,
    cumulativeDistanceKm: timeline.totalDistanceKm,
    activeLegDistanceKm: lastLeg.distanceKm,
    activeStop: lastLeg.toStop,
    destinationStop: lastLeg.toStop,
    visitedStopCount: stops.length,
    visitedCountryIds: Array.from(visitedIds),
    vehiclePosition: null,
    vehicleTangent: null,
    vehicleUp: null,
    vehicleTransport: null,
    cameraPosition: cam.position,
    cameraLookAt: cam.lookAt,
    cameraUp: cam.up,
    outroOpacity,
    stopPhotoOpacity: 0,
    legProgresses,
  };
}
