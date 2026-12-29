import { describe, expect, it } from "vitest";

import type { Seat, VenueConfig } from "../lib/types";
import {
  cinemaPresetPose,
  clampFov,
  clampPitch,
  clampToEnclosure,
  EYE_HEIGHT,
  eyePosition,
  focusPoint,
  lookAngles,
  MAX_LOOK_PITCH,
  MAX_SEAT_FOV,
  MIN_SEAT_FOV,
  orbitLimits,
  overviewPose,
  seatViewAngles,
  terraceElevationAt,
} from "./camera";

function makeSeat(overrides: Partial<Seat> = {}): Seat {
  return {
    id: 1,
    code: "101-R01-S001",
    section: "101",
    sectionName: "Section 101",
    level: "floor",
    tier: "premium",
    row: 0,
    rowLabel: "1",
    number: 1,
    x: 0,
    y: 2,
    z: 20,
    rotY: Math.PI,
    elevation: 2,
    priceKey: "premium",
    priceCents: 18900,
    status: "available",
    accessible: false,
    sightline: null,
    ...overrides,
  };
}

const stageConfig = {
  schema_version: "1.0",
  type: "arena",
  units: "meters",
  dimensions: { width: 80, depth: 70, height: 30 },
  stage: { label: "Stage", shape: "rect", center: [0, 1, -20], width: 30, depth: 12, height: 1.2, focus_height: 2 },
  screens: [],
  levels: [],
  obstructions: [],
  enclosure: { shape: "oval", half_width: 40, half_depth: 35, wall_height: 24, roof: true, roof_height: 26, shell_color: "#162026" },
} as unknown as VenueConfig;

describe("camera engine", () => {
  it("places the eye at the seat floor point plus seated eye height", () => {
    const seat = makeSeat({ x: 3, y: 2.5, z: 20 });
    expect(eyePosition(seat)).toEqual([3, 2.5 + EYE_HEIGHT, 20]);
    expect(EYE_HEIGHT).toBe(1.15);
  });

  it("focuses on the stage centre raised by stage height and focus height", () => {
    expect(focusPoint(stageConfig)).toEqual([0, 1 + 1.2 + 2, -20]);
  });

  it("falls back to the field centre, then the origin, when no stage exists", () => {
    const fieldConfig = {
      ...stageConfig,
      stage: null,
      field: { label: "Pitch", shape: "oval", center: [2, -4], radius_x: 30, radius_z: 20, radius: 10, half_width: 1, half_depth: 1, surface: "pitch" },
    } as unknown as VenueConfig;
    expect(focusPoint(fieldConfig)).toEqual([2, 0.8, -4]);
    const empty = { ...stageConfig, stage: null, screens: [], field: null } as unknown as VenueConfig;
    expect(focusPoint(empty)).toEqual([0, 1, 0]);
  });

  it("computes yaw/pitch that aim a -Z forward camera at the target", () => {
    // Looking straight toward -Z: yaw 0, pitch 0
    const straight = lookAngles([0, 1, 10], [0, 1, 0]);
    expect(straight.yaw).toBeCloseTo(0, 6);
    expect(straight.pitch).toBeCloseTo(0, 6);
    // Looking toward +X (to the right of -Z): yaw = -PI/2
    const right = lookAngles([0, 1, 0], [10, 1, 0]);
    expect(right.yaw).toBeCloseTo(-Math.PI / 2, 6);
    // Target above the eye: positive pitch
    const up = lookAngles([0, 1, 0], [0, 11, 0]);
    expect(up.pitch).toBeCloseTo(Math.PI / 2, 4);
    // Direction check: the rotated forward vector must point at the target
    const from: [number, number, number] = [5, 3, 18];
    const to: [number, number, number] = [-2, 4.2, -19];
    const angles = lookAngles(from, to);
    const dir = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const cosP = Math.cos(angles.pitch);
    const forward = [-Math.sin(angles.yaw) * cosP, Math.sin(angles.pitch), -Math.cos(angles.yaw) * cosP];
    expect(forward[0]).toBeCloseTo(dir[0] / len, 6);
    expect(forward[1]).toBeCloseTo(dir[1] / len, 6);
    expect(forward[2]).toBeCloseTo(dir[2] / len, 6);
  });

  it("aims the seat view from the eye point at the stage", () => {
    const seat = makeSeat({ x: 0, y: 2, z: 20 });
    const angles = seatViewAngles(seat, stageConfig);
    const eye = eyePosition(seat);
    const focus = focusPoint(stageConfig);
    const dz = focus[2] - eye[2];
    expect(angles.yaw).toBeCloseTo(0, 6); // focus is straight ahead (-Z)
    expect(angles.pitch).toBeCloseTo(Math.atan2(focus[1] - eye[1], Math.abs(dz)), 6);
  });

  it("clamps pitch and field of view to safe ranges", () => {
    expect(clampPitch(10)).toBe(MAX_LOOK_PITCH);
    expect(clampPitch(-10)).toBe(-MAX_LOOK_PITCH);
    expect(clampFov(1)).toBe(MIN_SEAT_FOV);
    expect(clampFov(120)).toBe(MAX_SEAT_FOV);
  });

  it("builds an interior overview for roofed venues and an exterior one for open venues", () => {
    const inside = overviewPose(stageConfig);
    expect(inside.position[1]).toBeLessThan(stageConfig.enclosure.roof_height);
    expect(inside.position[1]).toBeGreaterThan(5);
    expect(inside.position[2]).toBeLessThan(stageConfig.enclosure.half_depth);

    const openConfig = {
      ...stageConfig,
      enclosure: { ...stageConfig.enclosure, roof: false, half_width: 60, half_depth: 45, wall_height: 20 },
    } as unknown as VenueConfig;
    const outside = overviewPose(openConfig);
    expect(outside.position[2]).toBeGreaterThan(openConfig.enclosure.half_depth);
    expect(outside.position[1]).toBeGreaterThan(10);
    expect(outside.target).toEqual([0, 1, 0]);

    const limits = orbitLimits(openConfig);
    expect(limits.maxDistance).toBeGreaterThan(limits.minDistance);
    expect(limits.maxPolarAngle).toBeLessThan(Math.PI / 2);
  });

  it("keeps the orbit radius of a roofed venue close to the house view, never outside the walls", () => {
    const pose = overviewPose(stageConfig);
    const start = Math.hypot(
      pose.position[0] - pose.target[0],
      pose.position[1] - pose.target[1],
      pose.position[2] - pose.target[2],
    );
    const limits = orbitLimits(stageConfig);
    expect(limits.maxDistance).toBeGreaterThanOrEqual(start);
    expect(limits.maxDistance).toBeLessThanOrEqual(start * 1.4);
    // Far below the old 2.6 x span, which let the camera fly out through the shell.
    expect(limits.maxDistance).toBeLessThan(stageConfig.enclosure.half_depth * 2.6);
  });

  it("clamps a camera position inside a roofed enclosure and leaves open venues alone", () => {
    // Outside the side wall and above the roof: pulled back inside the oval and under the roof.
    const [x, y, z] = clampToEnclosure(stageConfig, [70, 60, 0]);
    expect(x).toBeLessThan(stageConfig.enclosure.half_width);
    expect(Math.abs(x)).toBeCloseTo(stageConfig.enclosure.half_width - 1.2, 5);
    expect(y).toBeLessThan(stageConfig.enclosure.roof_height);
    expect(z).toBe(0);
    // A diagonal point outside the oval is scaled in, not simply boxed.
    const corner = clampToEnclosure(stageConfig, [38, 10, 33]);
    const rx = stageConfig.enclosure.half_width - 1.2;
    const rz = stageConfig.enclosure.half_depth - 1.2;
    expect((corner[0] / rx) ** 2 + (corner[2] / rz) ** 2).toBeCloseTo(1, 5);
    // Never below the floor.
    expect(clampToEnclosure(stageConfig, [0, -5, 0])[1]).toBe(1);
    // Inside the room: unchanged.
    expect(clampToEnclosure(stageConfig, [0, 10, 20])).toEqual([0, 10, 20]);
    // Open venue: unchanged even when far outside.
    const openConfig = { ...stageConfig, enclosure: { ...stageConfig.enclosure, roof: false } } as unknown as VenueConfig;
    expect(clampToEnclosure(openConfig, [200, 120, 300])).toEqual([200, 120, 300]);
  });

  it("keeps cinema interior camera presets inside walls, below ceiling, and above stepped rows", () => {
    const cinemaConfig = {
      schema_version: "1.0",
      type: "cinema",
      units: "meters",
      dimensions: { width: 24, depth: 30, height: 14.4 },
      stage: null,
      field: null,
      screens: [{ id: "screen-1", label: "Screen 1", kind: "projection", center: [0, 5.8, -14.2], width: 16, height: 7.4, normal: [0, 0, 1] }],
      levels: [
        {
          id: "stalls",
          name: "Auditorium",
          sections: [
            {
              code: "C",
              name: "Centre",
              tier: "premium",
              layout: { kind: "straight", origin: [0, -5.2], angle: 0 },
              rows: 14,
              seats_per_row: 10,
              seat_pitch: 0.78,
              row_depth: 1.15,
              row_rise: 0.38,
              elevation: 0.35,
            },
          ],
        },
      ],
      obstructions: [],
      enclosure: { shape: "rect", half_width: 12, half_depth: 15, wall_height: 13.8, roof: true, roof_height: 14.4, shell_color: "#1b1f27" },
    } as unknown as VenueConfig;

    for (const preset of ["overview", "rear", "front", "technical"] as const) {
      const pose = cinemaPresetPose(cinemaConfig, preset);
      expect(Math.abs(pose.position[0])).toBeLessThan(cinemaConfig.enclosure.half_width);
      expect(Math.abs(pose.position[2])).toBeLessThan(cinemaConfig.enclosure.half_depth);
      expect(pose.position[1]).toBeGreaterThan(0.5);
      expect(pose.position[1]).toBeLessThan(cinemaConfig.enclosure.roof_height);
    }

    const rowDeckY = terraceElevationAt(cinemaConfig, 0, 5.0);
    expect(rowDeckY).toBeGreaterThan(3.0);
    const clampedOnRow = clampToEnclosure(cinemaConfig, [0, 0.2, 5.0], 0.85);
    expect(clampedOnRow[1]).toBeGreaterThanOrEqual(rowDeckY + 0.7);
  });
});
