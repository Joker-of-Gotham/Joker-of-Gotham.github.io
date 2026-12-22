import * as THREE from "three";
import { OBSERVATORY_TIMELINE } from "./timeline";
import type { Vec3Tuple } from "./types";

export const OBSERVATORY_WORLD_SPAN = 459;

/**
 * Six composed chapter endpoints. The lateral alternation is intentional: it
 * reveals a new relationship at every stop instead of repeating a centre-line
 * dolly along the meridian deck.
 */
export const OBSERVATORY_CAMERA_CONTROL_POINTS: readonly Vec3Tuple[] = [
  [0, 11.7, 46],
  [-1.8, 8.5, -38],
  [3.8, 9.2, -120],
  [-2, 14.5, -204],
  [1.2, 8.7, -286],
  [0, 10, -354]
] as const;

export const OBSERVATORY_LOOK_CONTROL_POINTS: readonly Vec3Tuple[] = [
  [0, 9.3, -14],
  [18, 7.7, -80],
  [-1, 6.2, -167],
  [-20, 10.7, -247],
  [-18, 8.5, -329],
  [0, 9.8, -408]
] as const;

export interface ObservatoryCameraRouteSample {
  position: Vec3Tuple;
  lookAt: Vec3Tuple;
  tangent: Vec3Tuple;
}

export interface ObservatoryAspectFraming {
  lateralScale: number;
  verticalOffset: number;
  avatarScale: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const vectors = (points: readonly Vec3Tuple[]) => points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
// Each leg has a midpoint. Dip through the cord, clear the two bridges, then
// rise over the roofline. Look ahead independently to lead the turns.
function makeTrack(stops: readonly Vec3Tuple[], midpoints: Vec3Tuple[]) {
  const knots = stops.flatMap((p, i) => i < midpoints.length ? [p, midpoints[i]] : [p]);
  return new THREE.CatmullRomCurve3(vectors(knots), false, "centripetal");
}
const cameraCurve = makeTrack(OBSERVATORY_CAMERA_CONTROL_POINTS, [
  [1.1, 5.1, 4], [2.6, 6.4, -79], [0, 11.4, -162], [-4.3, 12, -245], [1.9, 11.5, -320]
]);
const lookCurve = makeTrack(OBSERVATORY_LOOK_CONTROL_POINTS, [
  [1.8, 6.4, -47], [9, 6.3, -126], [-7, 6.3, -212], [-17, 8.7, -295], [-6, 8.9, -373]
]);

export interface CameraMotion { position: number; velocity: number }

// Small offset around the authored frame. The lens stays aimed at the
// landmark, with less motion in portrait and while traversing the canal.
export function canalDrift(seconds: number, velocity: number, portrait: number) {
  const scale = (1 - .58 * portrait) / (1 + .64 * velocity * velocity);
  return {
    x: scale * (.43 * Math.sin(seconds * .21) + .13 * Math.sin(seconds * .39)),
    y: scale * (.115 * Math.sin(seconds * .53) + .065 * Math.sin(seconds * .29)),
    z: scale * .5 * Math.sin(seconds * .26),
    roll: scale * .0017 * Math.sin(seconds * .33)
  };
}

/** Exact critically damped step. Preserve velocity on retargeting without overshooting a stop. */
export function advanceCamera(motion: CameraMotion, target: number, dt: number): CameraMotion {
  const gap = motion.position - target;
  if (Math.abs(gap) < .000015 && Math.abs(motion.velocity) < .00015) return { position: target, velocity: 0 };
  const rate = 10.5;
  const decay = Math.exp(-rate * dt);
  const slope = motion.velocity + rate * gap;
  const nextGap = (gap + slope * dt) * decay;
  if (nextGap * gap <= 0) return { position: target, velocity: 0 };
  const position = target + nextGap;
  if (position < 0 || position > 5) return { position: THREE.MathUtils.clamp(position, 0, 5), velocity: 0 };
  return { position, velocity: (motion.velocity - rate * slope * dt) * decay };
}
const routeStops = OBSERVATORY_TIMELINE.map((keyframe) => keyframe.routeProgress);

/** Maps the non-uniform story route values onto the six exact spline knots. */
function routeProgressToSplineProgress(progress: number): number {
  const bounded = clamp01(progress);
  if (bounded <= routeStops[0]) return 0;
  if (bounded >= routeStops[routeStops.length - 1]) return 1;

  for (let index = 0; index < routeStops.length - 1; index += 1) {
    const start = routeStops[index];
    const end = routeStops[index + 1];
    if (bounded <= end) {
      const localProgress = (bounded - start) / Math.max(Number.EPSILON, end - start);
      return (index + localProgress) / (routeStops.length - 1);
    }
  }

  return 1;
}

/** Keeps authored widescreen composition legible on portrait and ultrawide viewports. */
export function calculateObservatoryAspectFraming(aspect: number): ObservatoryAspectFraming {
  const safeAspect = Math.max(0.42, Math.min(2.6, aspect));
  if (safeAspect < 0.8) {
    const portraitProgress = (safeAspect - 0.42) / 0.38;
    return {
      // Authored offsets are camera-space world units. Portrait horizontal FOV
      // is narrow, so multiplying those offsets pushes the guide completely
      // off-screen. Collapse the offset and footprint together instead.
      lateralScale: THREE.MathUtils.lerp(0.26, 0.38, portraitProgress),
      verticalOffset: THREE.MathUtils.lerp(-0.1, 0.02, portraitProgress),
      avatarScale: THREE.MathUtils.lerp(0.25, 0.34, portraitProgress)
    };
  }
  if (safeAspect < 1.1) {
    const transition = (safeAspect - 0.8) / 0.3;
    return {
      lateralScale: THREE.MathUtils.lerp(0.38, 1, transition),
      verticalOffset: THREE.MathUtils.lerp(0.02, 0, transition),
      avatarScale: THREE.MathUtils.lerp(0.34, 1, transition)
    };
  }
  if (safeAspect > 1.9) {
    return {
      lateralScale: 1 + (safeAspect - 1.9) * 0.12,
      verticalOffset: 0,
      avatarScale: 1
    };
  }
  return { lateralScale: 1, verticalOffset: 0, avatarScale: 1 };
}

/**
 * Samples independent position and look splines while pinning every authored
 * chapter route value to its exact composition. Inter-chapter motion remains a
 * single continuous Catmull-Rom journey.
 */
export function sampleObservatoryCameraRoute(progress: number): ObservatoryCameraRouteSample {
  const t = routeProgressToSplineProgress(progress);
  const position = cameraCurve.getPoint(t);
  const lookAt = lookCurve.getPoint(t);
  const tangent = cameraCurve.getTangent(t).normalize();
  return {
    position: [position.x, position.y, position.z],
    lookAt: [lookAt.x, lookAt.y, lookAt.z],
    tangent: [tangent.x, tangent.y, tangent.z]
  };
}

export function getObservatoryCameraRouteLength(): number {
  return cameraCurve.getLength();
}
