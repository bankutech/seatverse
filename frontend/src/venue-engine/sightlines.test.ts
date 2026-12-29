import { describe, expect, it } from "vitest";

import type { VenueConfig } from "../lib/types";
import { decodeInventory } from "../lib/api";
import { EYE_HEIGHT, focusPoint } from "./camera";
import { evaluateSightline, obstructionBoxes, segmentIntersectsAabb, viewingTargets } from "./sightlines";

const baseConfig = {
  schema_version: "1.0",
  type: "arena",
  units: "meters",
  dimensions: { width: 80, depth: 70, height: 30 },
  stage: { label: "Stage", shape: "rect", center: [0, 1, -20], width: 30, depth: 12, height: 1.2, focus_height: 2 },
  screens: [],
  field: null,
  levels: [],
  obstructions: [],
  enclosure: { shape: "oval", half_width: 40, half_depth: 35, wall_height: 24, roof: true, roof_height: 26, shell_color: "#162026" },
} as unknown as VenueConfig;

const seatAt = (x: number, z: number, rotY = Math.PI, y = 2) => ({ x, y, z, rotY });

describe("sightline geometry mirror", () => {
  it("builds stage-centred viewing targets", () => {
    const targets = viewingTargets(baseConfig);
    expect(targets.primary.label).toBe("Stage centre");
    expect(targets.primary.point).toEqual([0, 4.2, -20]);
    expect(targets.secondary.map((t) => t.label)).toEqual(["Stage left", "Stage right", "Downstage centre"]);
  });

  it("uses screen targets when a cinema has screens and no stage", () => {
    const cinema = {
      ...baseConfig,
      stage: null,
      screens: [{ id: "main", label: "Main screen", kind: "projection", center: [0, 5, -18], width: 16, height: 7, normal: [0, 0, 1] }],
    } as unknown as VenueConfig;
    const targets = viewingTargets(cinema);
    expect(targets.primary.label).toBe("Main screen");
    expect(targets.primary.point).toEqual([0, 5, -18]);
    expect(targets.secondary).toHaveLength(4);
  });

  it("uses field targets for open stadiums", () => {
    const stadium = {
      ...baseConfig,
      stage: null,
      field: { label: "Pitch", shape: "oval", center: [0, 0], radius_x: 60, radius_z: 40, radius: 0, half_width: 0, half_depth: 0, surface: "pitch" },
    } as unknown as VenueConfig;
    const targets = viewingTargets(stadium);
    expect(targets.primary.label).toBe("Pitch centre");
    expect(targets.secondary).toHaveLength(4);
    expect(targets.secondary[0].point[0]).toBeCloseTo(-27, 5);
  });

  it("aims at the field and updates stored scoreboard estimates without moving the seat", () => {
    const config = {
      ...baseConfig, type: "stadium", stage: null, focus: [0, 17, -103],
      field: { label: "Oval", shape: "oval", center: [0, 0], radius_x: 62, radius_z: 68 },
      screens: [{ label: "North scoreboard", kind: "scoreboard", center: [0, 17, -103] }],
    } as unknown as VenueConfig;
    const inventory = decodeInventory({
      config, columns: ["id", "x", "y", "z", "rotY", "status", "sightline"],
      seats: [[15, 0, 0.6, -74, 0, "booked", { primary_target: "North scoreboard" }]],
    });
    expect(focusPoint(config)).toEqual([0, 0.8, 0]);
    expect(inventory.seatsById.get(15)).toMatchObject({
      z: -74, status: "booked",
      sightline: { primary_target: "Oval centre", distance_m: 74, offset_deg: 0 },
    });
  });

  it("detects a segment through an axis-aligned box and ignores misses", () => {
    // Through the middle of the box
    expect(segmentIntersectsAabb([0, 2, 10], [0, 2, -10], [-1, 0, -2], [1, 4, 2])).toBe(true);
    // Passes above the box
    expect(segmentIntersectsAabb([0, 6, 10], [0, 6, -10], [-1, 0, -2], [1, 4, 2])).toBe(false);
    // Passes beside the box
    expect(segmentIntersectsAabb([5, 2, 10], [5, 2, -10], [-1, 0, -2], [1, 4, 2])).toBe(false);
    // Origin inside the box counts as blocked
    expect(segmentIntersectsAabb([0, 2, 0], [0, 2, -10], [-1, 0, -2], [1, 4, 2])).toBe(true);
  });

  it("reports a clear, centred sightline with the expected distance and rating", () => {
    const targets = viewingTargets(baseConfig);
    const sight = evaluateSightline(seatAt(0, 20), targets, []);
    // Horizontal distance from z=20 to stage centre at z=-20
    expect(sight.distance_m).toBeCloseTo(40, 5);
    // Eye at 2 + 1.15 = 3.15; target at 4.2 over 40 m
    expect(sight.elevation_deg).toBeCloseTo((Math.atan2(4.2 - (2 + EYE_HEIGHT), 40) * 180) / Math.PI, 1);
    expect(sight.offset_deg).toBeCloseTo(0, 1);
    expect(sight.quality).toBe("clear");
    // 40 m (over 30) costs one star, nothing else does
    expect(sight.rating).toBe(4);
    expect(sight.source).toBe("geometry_simulation");
    expect(sight.eye_height_m).toBe(1.15);
    expect(sight.blockers).toEqual([]);
    expect(sight.total_targets).toBe(4);
  });

  it("signs the off-axis angle: target to the viewer's left is negative, right is positive", () => {
    const targets = viewingTargets(baseConfig);
    // Seat to the right of centre facing straight at the back wall: stage is to the viewer's left
    const rightSide = evaluateSightline(seatAt(15, 20), targets, []);
    expect(rightSide.offset_deg).toBeLessThan(-20);
    // Seat to the left of centre facing straight at the back wall: stage is to the viewer's right
    const leftSide = evaluateSightline(seatAt(-15, 20), targets, []);
    expect(leftSide.offset_deg).toBeGreaterThan(20);
    expect(leftSide.offset_deg).toBeCloseTo(-rightSide.offset_deg, 5);
  });

  it("reduces the rating for far or steeply angled seats", () => {
    const targets = viewingTargets(baseConfig);
    const far = evaluateSightline(seatAt(0, 60), targets, []);
    expect(far.distance_m).toBeCloseTo(80, 5);
    expect(far.rating).toBe(3); // over 30 m and over 52 m

    const side = evaluateSightline(seatAt(45, 0), targets, []);
    expect(Math.abs(side.offset_deg)).toBeGreaterThan(60);
    expect(side.rating).toBeLessThanOrEqual(3);
  });

  it("penalizes steep vertical viewing angles", () => {
    const targets = viewingTargets(baseConfig);
    const steep = evaluateSightline({ x: 0, y: -2, z: -18, rotY: Math.PI }, targets, []);
    expect(steep.elevation_deg).toBeGreaterThan(33);
    expect(steep.rating).toBeLessThanOrEqual(3);
  });

  it("marks the sightline obstructed and rates it 1 when the primary target is blocked", () => {
    const config = {
      ...baseConfig,
      obstructions: [{ id: "overhang", label: "Balcony overhang", kind: "balcony_overhang", min: [-10, 0, 0], max: [10, 10, 5] }],
    } as unknown as VenueConfig;
    const sight = evaluateSightline(seatAt(0, 20), viewingTargets(config), obstructionBoxes(config));
    expect(sight.quality).toBe("obstructed");
    expect(sight.rating).toBe(1);
    expect(sight.blockers).toContain("overhang");
    expect(sight.blocked_targets).toBeGreaterThanOrEqual(1);
  });

  it("marks the sightline partial when only a secondary target is blocked", () => {
    const config = {
      ...baseConfig,
      obstructions: [{ id: "wing", label: "Stage-left wing tower", kind: "pillar", min: [-12, 3, -21], max: [-8.5, 9, -19] }],
    } as unknown as VenueConfig;
    const sight = evaluateSightline(seatAt(0, 20), viewingTargets(config), obstructionBoxes(config));
    expect(sight.quality).toBe("partial");
    expect(sight.blocked_targets).toBe(1);
    expect(sight.total_targets).toBe(4);
    expect(sight.blockers).toEqual(["wing"]);
    // 40 m (-1) and partial (-1)
    expect(sight.rating).toBe(3);
  });
});
