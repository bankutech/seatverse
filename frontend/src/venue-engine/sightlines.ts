/**
 * TypeScript mirror of backend/app/geometry/sightlines.py.
 *
 * The backend computes and stores sightline metadata on every seat. This module
 * repeats the same deterministic rules on the client so the venue builder can
 * preview sightlines before an event exists, and so both sides stay testable.
 * It is a geometry simulation, never a claim of photographic accuracy.
 */

import type { Sightline, Vec3, VenueConfig } from "../lib/types";
import { EYE_HEIGHT, hasFieldWithScoreboard } from "./camera";

export interface TargetPoint {
  label: string;
  point: Vec3;
}

export interface SightTargets {
  primary: TargetPoint;
  secondary: TargetPoint[];
}

export interface ObstructionBox {
  id: string;
  label: string;
  kind: string;
  min: Vec3;
  max: Vec3;
}

export interface SightSeat {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const point = (label: string, x: number, y: number, z: number): TargetPoint => ({
  label,
  point: [round(x, 3), round(y, 3), round(z, 3)],
});

export function viewingTargets(config: VenueConfig): SightTargets {
  const stage = config.stage;
  if (stage) {
    const [cx, cy, cz] = stage.center;
    const top = cy + stage.height;
    const focusHeight = stage.focus_height ?? 1;
    const primary = point("Stage centre", cx, top + focusHeight, cz);
    const secondary: TargetPoint[] = [
      point("Stage left", cx - stage.width * 0.3, top + focusHeight, cz),
      point("Stage right", cx + stage.width * 0.3, top + focusHeight, cz),
      point("Downstage centre", cx, top + focusHeight, cz + stage.depth * 0.35),
    ];
    if (config.screens.length > 0) {
      const screen = config.screens[0];
      secondary.push(point(screen.label, ...screen.center));
    }
    return { primary, secondary };
  }

  if (config.screens.length > 0 && !hasFieldWithScoreboard(config)) {
    const main = config.screens[0];
    const [sx, sy, sz] = main.center;
    return {
      primary: point(main.label, sx, sy, sz),
      secondary: [
        point(`${main.label} top left`, sx - main.width * 0.35, sy + main.height * 0.35, sz),
        point(`${main.label} top right`, sx + main.width * 0.35, sy + main.height * 0.35, sz),
        point(`${main.label} bottom left`, sx - main.width * 0.35, sy - main.height * 0.35, sz),
        point(`${main.label} bottom right`, sx + main.width * 0.35, sy - main.height * 0.35, sz),
      ],
    };
  }

  const field = config.field;
  if (field) {
    const [fx, fz] = field.center;
    let rx: number;
    let rz: number;
    if (field.shape === "oval") {
      rx = field.radius_x * 0.45;
      rz = field.radius_z * 0.45;
    } else if (field.shape === "circle") {
      rx = field.radius * 0.45;
      rz = field.radius * 0.45;
    } else {
      rx = field.half_width * 0.45;
      rz = field.half_depth * 0.45;
    }
    return {
      primary: point(`${field.label} centre`, fx, 0.6, fz),
      secondary: [
        point(`${field.label} near left`, fx - rx, 0.6, fz + rz),
        point(`${field.label} near right`, fx + rx, 0.6, fz + rz),
        point(`${field.label} far left`, fx - rx, 0.6, fz - rz),
        point(`${field.label} far right`, fx + rx, 0.6, fz - rz),
      ],
    };
  }

  const [fx, fy, fz] = config.focus ?? [0, 1, 0];
  return { primary: point("Focus", fx, fy, fz), secondary: [] };
}

export function obstructionBoxes(config: VenueConfig): ObstructionBox[] {
  return config.obstructions.map((item) => ({
    id: item.id,
    label: item.label,
    kind: item.kind,
    min: item.min,
    max: item.max,
  }));
}

/** Slab test: does the closed segment origin -> target pass through the AABB? */
export function segmentIntersectsAabb(origin: Vec3, target: Vec3, boxMin: Vec3, boxMax: Vec3): boolean {
  let tmin = 0;
  let tmax = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const direction = target[axis] - origin[axis];
    if (Math.abs(direction) < 1e-12) {
      if (origin[axis] < boxMin[axis] || origin[axis] > boxMax[axis]) return false;
      continue;
    }
    let t1 = (boxMin[axis] - origin[axis]) / direction;
    let t2 = (boxMax[axis] - origin[axis]) / direction;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

function blockingIds(eye: Vec3, target: Vec3, boxes: ObstructionBox[]): string[] {
  return boxes.filter((box) => segmentIntersectsAabb(eye, target, box.min, box.max)).map((box) => box.id);
}

export function evaluateSightline(
  seat: SightSeat,
  targets: SightTargets,
  boxes: ObstructionBox[],
  eyeHeight: number = EYE_HEIGHT,
): Sightline {
  const eye: Vec3 = [seat.x, seat.y + eyeHeight, seat.z];
  const primary = targets.primary.point;
  const dx = primary[0] - eye[0];
  const dz = primary[2] - eye[2];
  const horizontal = Math.hypot(dx, dz);
  const distance = Math.max(horizontal, 1e-6);
  const elevationDeg = (Math.atan2(primary[1] - eye[1], distance) * 180) / Math.PI;

  const facingX = Math.sin(seat.rotY);
  const facingZ = Math.cos(seat.rotY);
  const rightX = -Math.cos(seat.rotY);
  const rightZ = Math.sin(seat.rotY);
  const dirX = dx / distance;
  const dirZ = dz / distance;
  const lateral = dirX * rightX + dirZ * rightZ;
  const ahead = dirX * facingX + dirZ * facingZ;
  const offsetDeg = (Math.atan2(lateral, ahead) * 180) / Math.PI;

  const primaryBlockers = blockingIds(eye, primary, boxes);
  let blocked = primaryBlockers.length > 0 ? 1 : 0;
  const blockerLabels = new Set(primaryBlockers);
  let total = 1;
  for (const target of targets.secondary) {
    total += 1;
    const hits = blockingIds(eye, target.point, boxes);
    if (hits.length > 0) {
      blocked += 1;
      hits.forEach((id) => blockerLabels.add(id));
    }
  }

  const quality: Sightline["quality"] = primaryBlockers.length > 0 ? "obstructed" : blocked > 0 ? "partial" : "clear";

  let rating = 5;
  const targetLabel = targets.primary.label.toLowerCase();
  const isLargeField = /^(field|oval|pitch)( centre)?$/.test(targetLabel) || targetLabel.startsWith("centre ");
  const farCutoff = isLargeField ? 85 : 30;
  const veryFarCutoff = isLargeField ? 115 : 52;
  if (distance > farCutoff) rating -= 1;
  if (distance > veryFarCutoff) rating -= 1;
  if (Math.abs(offsetDeg) > 30) rating -= 1;
  if (Math.abs(offsetDeg) > 60) rating -= 1;
  if (distance < 12 && Math.abs(offsetDeg) > 35) rating -= 1;
  if (Math.abs(elevationDeg) > 25) rating -= 1;
  if (Math.abs(elevationDeg) > 33) rating -= 1;
  if (quality === "partial") rating -= 1;
  if (quality === "obstructed") rating = 1;
  rating = Math.max(1, Math.min(5, rating));

  return {
    source: "geometry_simulation",
    distance_m: round(horizontal, 2),
    elevation_deg: round(elevationDeg, 1),
    offset_deg: round(offsetDeg, 1),
    quality,
    rating,
    blocked_targets: blocked,
    total_targets: total,
    blockers: Array.from(blockerLabels).sort(),
    primary_target: targets.primary.label,
    eye_height_m: eyeHeight,
  };
}

export function seatObstructionBoxes(
  seats: Iterable<{ code?: string; x: number; y: number; z: number }>,
  halfWidth: number = 0.24,
  backHeight: number = 1.12,
): ObstructionBox[] {
  const boxes: ObstructionBox[] = [];
  for (const s of seats) {
    boxes.push({
      id: `seat:${s.code ?? "seat"}`,
      label: "Foreground seat",
      kind: "seat",
      min: [s.x - halfWidth, s.y + 0.35, s.z - halfWidth],
      max: [s.x + halfWidth, s.y + backHeight, s.z + halfWidth],
    });
  }
  return boxes;
}

export function computeSeatScore(sight: Sightline): number {
  let score = 100;
  score -= Math.min(30, Math.round(Math.max(0, Math.abs(sight.offset_deg) - 10) * 0.7));
  score -= Math.min(25, Math.round(Math.max(0, Math.abs(sight.elevation_deg) - 15) * 1.1));
  if (sight.distance_m > 30) score -= Math.min(20, Math.round((sight.distance_m - 30) * 0.5));
  if (sight.quality === "partial") score -= 18;
  if (sight.quality === "obstructed") score -= 45;
  return Math.max(10, Math.min(100, score));
}
