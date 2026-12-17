import * as THREE from 'three';
import type { LegMetrics, TripSettings, TripStop } from '../types';
import {
  GLOBE_RADIUS,
  easeInOutCubic,
  easeInOutSine,
  easeOutCubic,
  haversineKm,
  latLngToVector3,
  slerpUnit,
} from './geo';
import {
  computePathDistanceKm,
  evaluateLegPosition,
  isGroundTransport,
} from './routing';

export interface TripTimeline {
  legs: LegMetrics[];
  stopCameraDistances: number[];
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
  visitedStopCount: number; // 1-indexed count of reached stops
  visitedCountryIds: string[];
  vehiclePosition: THREE.Vector3 | null;
  vehicleTangent: THREE.Vector3 | null;
  vehicleUp: THREE.Vector3 | null;
  vehicleTransport: TripStop['transportFromPrev'] | null;
  cameraPosition: THREE.Vector3;
  cameraLookAt: THREE.Vector3;
  cameraUp: THREE.Vector3;
  introOpacity: number; // 0..1 for hero intro title card
  introProgress: number; // 0..1 normalized intro phase progress
  outroOpacity: number; // 0..1 for summary outro card
  outroProgress: number; // 0..1 normalized outro phase progress
  stopPhotoOpacity: number; // 0..1
  arrivalPulse: number; // 0..1 ripple expansion on stop arrival
  legProgresses: number[];
}

function computeLegPeakCameraDistance(
  legDistanceKm: number,
  aspectRatio: TripSettings['aspectRatio']
): number {
  const portraitBoost =
    aspectRatio === '9:16' ? 1.16 : aspectRatio === '4:5' ? 1.06 : 1.0;
  const base = THREE.MathUtils.clamp(196 + (legDistanceKm / 10000) * 105, 196, 295);
  return base * portraitBoost;
}

function computeStopCameraDistances(
  legs: LegMetrics[],
  stopCount: number,
  aspectRatio: TripSettings['aspectRatio']
): number[] {
  const portraitBoost =
    aspectRatio === '9:16' ? 1.12 : aspectRatio === '4:5' ? 1.04 : 1.0;
  const minStopDist = 184 * portraitBoost;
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
  // Keep intro & outro durations comfortable in real seconds regardless of fast travel pace
  const introDuration = settings.introCard
    ? Math.max(1.8, settings.introDuration ?? 4.0)
    : settings.introSpin
      ? 2.2 / Math.pow(pace, 0.4)
      : 0.7;
  const outroDuration = settings.outroSummary
    ? Math.max(2.0, settings.outroDuration ?? 5.0)
    : 1.2;

  const legs: LegMetrics[] = [];
  let cursor = introDuration;
  let totalDistanceKm = 0;

  for (let i = 1; i < stops.length; i++) {
    const fromStop = stops[i - 1];
    const toStop = stops[i];
    const useRoad =
      isGroundTransport(toStop.transportFromPrev) &&
      toStop.roadPath &&
      toStop.roadPath.length >= 2;
    const dist = useRoad
      ? computePathDistanceKm(toStop.roadPath!)
      : haversineKm(fromStop.lat, fromStop.lng, toStop.lat, toStop.lng);
    totalDistanceKm += dist;

    const baseTravel = THREE.MathUtils.clamp(1.75 + (dist / 10000) * 1.75, 1.7, 3.5);
    const travelDur = baseTravel / pace;
    const hasMemory = Boolean(toStop.photoUrl || toStop.note?.trim());
    const dwellDur = (hasMemory ? 1.45 : 0.48) / Math.pow(pace, 0.65);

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
      roadPath: useRoad ? toStop.roadPath : undefined,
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

function computeCameraForTarget(
  targetUnit: THREE.Vector3,
  distanceFromCenter: number,
  cameraMode: TripSettings['cameraMode'],
  followHeading?: THREE.Vector3,
  followBlend = 0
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

  const altitude = Math.max(40, distanceFromCenter - GLOBE_RADIUS);
  const southTilt = THREE.MathUtils.clamp(0.15 + (altitude / 280) * 0.09, 0.14, 0.25);
  const cinematicDir = targetUnit
    .clone()
    .addScaledVector(localNorth, -southTilt)
    .normalize();

  // Follow / Chase Camera: smoothly trails behind vehicle heading along tangent plane
  if (cameraMode === 'follow' && followHeading && followBlend > 0.001) {
    // Project heading onto tangent plane at targetUnit
    const tangentFwd = followHeading
      .clone()
      .addScaledVector(targetUnit, -followHeading.dot(targetUnit));
    if (tangentFwd.lengthSq() > 1e-5) {
      tangentFwd.normalize();
      const chaseDir = targetUnit
        .clone()
        .addScaledVector(tangentFwd, -0.34)
        .normalize();
      const blendedDir = slerpUnit(cinematicDir, chaseDir, followBlend);
      const chaseDist = THREE.MathUtils.lerp(distanceFromCenter, Math.max(158, distanceFromCenter * 0.86), followBlend);
      const lookAhead = surfacePoint
        .clone()
        .addScaledVector(tangentFwd, 12 * followBlend)
        .lerp(new THREE.Vector3(0, 0, 0), 0.26);
      return {
        position: blendedDir.multiplyScalar(chaseDist),
        lookAt: lookAhead,
        up: targetUnit.clone().lerp(north, 0.45).normalize(),
      };
    }
  }

  const position = cinematicDir.multiplyScalar(distanceFromCenter);
  const lookAt = surfacePoint.clone().lerp(new THREE.Vector3(0, 0, 0), 0.36);

  return {
    position,
    lookAt,
    up: north.clone(),
  };
}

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
      introOpacity: 0,
      introProgress: 0,
      outroOpacity: 0,
      outroProgress: 0,
      stopPhotoOpacity: 0,
      arrivalPulse: 0,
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
      introOpacity: 0,
      introProgress: 0,
      outroOpacity: 0,
      outroProgress: 0,
      stopPhotoOpacity: firstStop.photoUrl ? 1 : 0,
      arrivalPulse: 0.4,
      legProgresses: [],
    };
  }

  const legProgresses = timeline.legs.map(() => 0);

  // 1. INTRO PHASE — long, unhurried cinematic title reveal while globe rotates into start city
  if (time < timeline.introDuration) {
    const rawIntro = time / Math.max(0.001, timeline.introDuration);
    const introT = easeInOutCubic(rawIntro);

    let camTargetUnit = firstUnit.clone();
    let camDist = THREE.MathUtils.lerp(295, firstStopDist, easeOutCubic(rawIntro));

    if (settings.introSpin) {
      const startLng = firstStop.lng - 85 * (1 - introT);
      const startLat = THREE.MathUtils.lerp(18, firstStop.lat, introT);
      camTargetUnit = latLngToVector3(startLat, startLng, 1);
      camDist = THREE.MathUtils.lerp(325, firstStopDist, introT);
    }

    // Generous hold envelope: fades in (0..0.16), holds solid (0.16..0.78), fades smoothly out (0.78..0.96)
    let introOpacity = 0;
    if (settings.introCard) {
      if (rawIntro < 0.16) {
        introOpacity = easeOutCubic(rawIntro / 0.16);
      } else if (rawIntro < 0.78) {
        introOpacity = 1;
      } else if (rawIntro < 0.96) {
        introOpacity = 1 - easeInOutCubic((rawIntro - 0.78) / 0.18);
      } else {
        introOpacity = 0;
      }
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
      introOpacity,
      introProgress: rawIntro,
      outroOpacity: 0,
      outroProgress: 0,
      stopPhotoOpacity: 0,
      arrivalPulse: rawIntro > 0.76 ? (rawIntro - 0.76) / 0.24 : 0,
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

      const u2 = latLngToVector3(leg.toStop.lat, leg.toStop.lng, 1);
      const startDist = timeline.stopCameraDistances[i] ?? 205;
      const endDist = timeline.stopCameraDistances[i + 1] ?? 205;
      const peakDist = computeLegPeakCameraDistance(leg.distanceKm, settings.aspectRatio);
      const extraLift = Math.max(0, peakDist - Math.max(startDist, endDist));

      if (time < leg.endTime) {
        const rawT = (time - leg.startTime) / Math.max(0.001, leg.endTime - leg.startTime);
        const easedT = easeInOutSine(rawT);
        legProgresses[i] = easedT;

        const { position: vehiclePos, unitDir } = evaluateLegPosition(
          leg.fromStop.lat,
          leg.fromStop.lng,
          leg.toStop.lat,
          leg.toStop.lng,
          leg.distanceKm,
          leg.transport,
          easedT,
          leg.roadPath
        );

        const dt = 0.012;
        const pPrev = evaluateLegPosition(
          leg.fromStop.lat,
          leg.fromStop.lng,
          leg.toStop.lat,
          leg.toStop.lng,
          leg.distanceKm,
          leg.transport,
          Math.max(0, easedT - dt),
          leg.roadPath
        ).position;
        const pNext = evaluateLegPosition(
          leg.fromStop.lat,
          leg.fromStop.lng,
          leg.toStop.lat,
          leg.toStop.lng,
          leg.distanceKm,
          leg.transport,
          Math.min(1, easedT + dt),
          leg.roadPath
        ).position;
        const tangent = pNext.sub(pPrev).normalize();

        const baseZoom = THREE.MathUtils.lerp(startDist, endDist, easeInOutCubic(rawT));
        const breathe = Math.pow(Math.sin(Math.PI * rawT), 1.4) * extraLift;
        const camDist = baseZoom + breathe;

        // Smooth bell envelope so follow-cam smoothly blends in & out across leg endpoints
        const followBlend = Math.sin(Math.PI * rawT);
        const cam = computeCameraForTarget(
          unitDir,
          camDist,
          settings.cameraMode,
          tangent,
          followBlend
        );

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
          vehicleUp: unitDir.clone(),
          vehicleTransport: leg.transport,
          cameraPosition: cam.position,
          cameraLookAt: cam.lookAt,
          cameraUp: cam.up,
          introOpacity: 0,
          introProgress: 1,
          outroOpacity: 0,
          outroProgress: 0,
          stopPhotoOpacity: 0,
          arrivalPulse: easedT > 0.94 ? (easedT - 0.94) / 0.06 * 0.25 : 0,
          legProgresses,
        };
      } else {
        legProgresses[i] = 1;
        if (leg.toStop.countryNumericId) visitedIds.add(leg.toStop.countryNumericId);

        const dwellT =
          (time - leg.endTime) / Math.max(0.001, leg.dwellEndTime - leg.endTime);

        const microBreath = Math.sin(Math.PI * dwellT) * 2.5;
        const camDist = endDist - microBreath;
        const cam = computeCameraForTarget(u2, camDist, settings.cameraMode);

        let photoOpacity = 0;
        if (leg.toStop.photoUrl) {
          if (dwellT < 0.2) photoOpacity = dwellT / 0.2;
          else if (dwellT > 0.82) photoOpacity = (1 - dwellT) / 0.18;
          else photoOpacity = 1;
        }

        const pPrev = evaluateLegPosition(
          leg.fromStop.lat,
          leg.fromStop.lng,
          leg.toStop.lat,
          leg.toStop.lng,
          leg.distanceKm,
          leg.transport,
          0.982,
          leg.roadPath
        ).position;
        const pEnd = evaluateLegPosition(
          leg.fromStop.lat,
          leg.fromStop.lng,
          leg.toStop.lat,
          leg.toStop.lng,
          leg.distanceKm,
          leg.transport,
          1,
          leg.roadPath
        ).position;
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
          introOpacity: 0,
          introProgress: 1,
          outroOpacity: 0,
          outroProgress: 0,
          stopPhotoOpacity: photoOpacity,
          arrivalPulse: 0.25 + dwellT * 0.75,
          legProgresses,
        };
      }
    }

    cumulativeBefore += leg.distanceKm;
    if (leg.toStop.countryNumericId) visitedIds.add(leg.toStop.countryNumericId);
    legProgresses[i] = 1;
  }

  // 3. OUTRO PHASE — smooth pullback + gentle slow orbital drift while summary holds clearly
  const lastLeg = timeline.legs[timeline.legs.length - 1];
  const outroStart = lastLeg.dwellEndTime;
  const outroT = THREE.MathUtils.clamp(
    (time - outroStart) / Math.max(0.001, timeline.outroDuration),
    0,
    1
  );
  // Pull back cleanly over the first 48% of outro, then gently orbit so the globe stays alive
  const pullbackT = easeInOutCubic(Math.min(1, outroT / 0.48));

  const lastUnit = latLngToVector3(lastLeg.toStop.lat, lastLeg.toStop.lng, 1);
  const lastStopDist =
    timeline.stopCameraDistances[timeline.stopCameraDistances.length - 1] ?? 210;

  const centroid = new THREE.Vector3();
  for (const s of stops) {
    centroid.add(latLngToVector3(s.lat, s.lng, 1));
  }
  if (centroid.lengthSq() < 1e-4) centroid.copy(lastUnit);
  else centroid.normalize();

  const overviewDir = slerpUnit(lastUnit, centroid, pullbackT);
  // Subtle slow East-West orbital drift after pullback so the outro feels alive and cinematic
  const driftAngle = Math.max(0, outroT - 0.35) * 0.14;
  if (driftAngle > 0) {
    overviewDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), driftAngle).normalize();
  }

  const endZoom = settings.aspectRatio === '9:16' ? 322 : 282;
  const camDist = THREE.MathUtils.lerp(lastStopDist, endZoom, pullbackT);
  const cam = computeCameraForTarget(overviewDir, camDist, settings.cameraMode);

  // Fade in cleanly early (0.08..0.24) and hold 100% solid through the end of the video!
  const outroOpacity = settings.outroSummary
    ? easeOutCubic(THREE.MathUtils.clamp((outroT - 0.08) / 0.18, 0, 1))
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
    introOpacity: 0,
    introProgress: 1,
    outroOpacity,
    outroProgress: outroT,
    stopPhotoOpacity: 0,
    arrivalPulse: 0,
    legProgresses,
  };
}
