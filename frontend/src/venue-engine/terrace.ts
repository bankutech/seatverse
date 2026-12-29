/**
 * Procedural tiered-deck ("terrace") geometry.
 *
 * Renders the stepped concrete under every seating section so the bowl, balcony and
 * floor blocks read as solid architecture instead of floating seats. Pure function of
 * the venue configuration: arcs, rings and straight blocks are handled generically.
 */

import * as THREE from "three";

import type { LevelSpec, SectionSpec, Vec3, VenueConfig } from "../lib/types";

type Quad = [Vec3, Vec3, Vec3, Vec3];

const DEG = Math.PI / 180;

export function effectiveTier(spec: SectionSpec): string {
  return spec.price_tier ?? spec.tier;
}

export function activeSections(config: VenueConfig): { level: LevelSpec; spec: SectionSpec }[] {
  const result: { level: LevelSpec; spec: SectionSpec }[] = [];
  for (const level of config.levels) {
    for (const spec of level.sections) {
      if (!spec.disabled) result.push({ level, spec });
    }
  }
  return result;
}

class GeometryAccumulator {
  private positions: number[] = [];
  private uvs: number[] = [];
  private normals: number[] = [];

  private vertex(p: Vec3, n: Vec3): void {
    this.positions.push(p[0], p[1], p[2]);
    this.uvs.push(p[0] + p[1], p[2] + p[1]);
    this.normals.push(n[0], n[1], n[2]);
  }

  triangle(a: Vec3, b: Vec3, c: Vec3, n: Vec3): void {
    this.vertex(a, n);
    this.vertex(b, n);
    this.vertex(c, n);
  }

  quad([a, b, c, d]: Quad, n: Vec3): void {
    this.triangle(a, b, c, n);
    this.triangle(a, c, d, n);
  }

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  build(): THREE.BufferGeometry | null {
    if (this.isEmpty) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const UP: Vec3 = [0, 1, 0];

function addArcSection(acc: GeometryAccumulator, spec: SectionSpec): void {
  const layout = spec.layout;
  if (layout.kind !== "arc" && layout.kind !== "ring") return;
  const rows = spec.rows;
  const rowDepth = spec.row_depth ?? 0.92;
  const rowRise = spec.row_rise ?? 0.36;
  const elevation = spec.elevation ?? 0;
  const [cx, cz] = layout.center;
  const start = layout.start_angle * DEG;
  const end = layout.end_angle * DEG;
  if (end <= start) return;
  // A single chord can miss the seat radius by more than a row on the upper levels.
  const segments = Math.ceil((end - start) / (3 * DEG));
  const at = (radius: number, angle: number, y: number): Vec3 =>
    [cx + radius * Math.sin(angle), y, cz - radius * Math.cos(angle)];
  for (let part = 0; part < segments; part++) {
    const a = start + (end - start) * part / segments;
    const b = start + (end - start) * (part + 1) / segments;
    const middle = (a + b) / 2;
    const inward: Vec3 = [-Math.sin(middle), 0, Math.cos(middle)];
    const outward: Vec3 = [Math.sin(middle), 0, -Math.cos(middle)];
    for (let row = 0; row < rows; row++) {
      const r = layout.inner_radius + (row - 0.5) * rowDepth;
      const outer = r + rowDepth;
      const y = elevation + row * rowRise;
      const bottom = row ? y - rowRise : Math.max(0, y - 0.6);
      acc.quad([at(r, a, y), at(r, b, y), at(outer, b, y), at(outer, a, y)], UP);
      if (y > bottom) {
        acc.quad([at(r, a, bottom), at(r, b, bottom), at(r, b, y), at(r, a, y)], inward);
      }
      if (row === rows - 1 && y > 0) {
        acc.quad([at(outer, b, 0), at(outer, a, 0), at(outer, a, y), at(outer, b, y)], outward);
      }
    }
  }
}

function addStraightSection(acc: GeometryAccumulator, spec: SectionSpec): void {
  const layout = spec.layout;
  if (layout.kind !== "straight") return;
  const rows = spec.rows;
  const seatsPerRow = spec.seats_per_row;
  const seatPitch = spec.seat_pitch ?? 0.56;
  const rowDepth = spec.row_depth ?? 0.92;
  const rowRise = spec.row_rise ?? 0.36;
  const elevation = spec.elevation ?? 0;
  const aisleWidth = spec.aisle_width ?? 1.3;
  const aisleCount = (spec.aisles_after ?? []).length;
  const width = seatsPerRow * seatPitch + aisleCount * aisleWidth;
  const half = width / 2 + 0.12;
  const heading = layout.angle * DEG;
  const fx = Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = Math.sin(heading);
  const [ox, oz] = layout.origin;
  // point(alongRight, distanceBackFromOrigin, y)
  const p = (right: number, back: number, y: number): Vec3 => [
    ox + rx * right - fx * back,
    y,
    oz + rz * right - fz * back,
  ];
  const forward: Vec3 = [fx, 0, fz];
  const backward: Vec3 = [-fx, 0, -fz];
  const leftVec: Vec3 = [-rx, 0, -rz];

  if (rowRise < 0.02) {
    const front = -0.5;
    const back = (rows - 1) * rowDepth + rowDepth - 0.46;
    acc.quad([p(-half, front, elevation), p(-half, back, elevation), p(half, back, elevation), p(half, front, elevation)], UP);
    if (elevation > 0.02) {
      acc.quad([p(-half, front, 0), p(half, front, 0), p(half, front, elevation), p(-half, front, elevation)], forward);
      acc.quad([p(-half, back, 0), p(half, back, 0), p(half, back, elevation), p(-half, back, elevation)], backward);
      acc.quad([p(-half, front, 0), p(-half, back, 0), p(-half, back, elevation), p(-half, front, elevation)], leftVec);
      acc.quad([p(half, front, 0), p(half, back, 0), p(half, back, elevation), p(half, front, elevation)], [rx, 0, rz]);
    }
    return;
  }

  for (let row = 0; row < rows; row += 1) {
    const center = row * rowDepth;
    const front = center - 0.46;
    const back = center + rowDepth - 0.46;
    const y = elevation + row * rowRise;
    const stepHeight = row === 0 ? Math.min(y, Math.max(rowRise, 0.4)) : rowRise;
    const bottom = Math.max(0, y - stepHeight);
    acc.quad([p(-half, front, y), p(-half, back, y), p(half, back, y), p(half, front, y)], UP);
    if (y > 0) {
      acc.quad([p(-half, front, 0), p(-half, back, 0), p(-half, back, y), p(-half, front, y)], leftVec);
      acc.quad([p(half, back, 0), p(half, front, 0), p(half, front, y), p(half, back, y)], [rx, 0, rz]);
    }
    acc.quad([p(-half, front, bottom), p(half, front, bottom), p(half, front, y), p(-half, front, y)], forward);
  }
  const backEdge = rows * rowDepth - 0.46;
  const topY = elevation + (rows - 1) * rowRise;
  acc.quad([p(-half, backEdge, 0), p(half, backEdge, 0), p(half, backEdge, topY), p(-half, backEdge, topY)], backward);
}

/** Build the merged stepped-deck geometry for every active section, or null if none. */
export function buildTerraceGeometry(config: VenueConfig): THREE.BufferGeometry | null {
  const acc = new GeometryAccumulator();
  for (const { spec } of activeSections(config)) {
    if (spec.layout.kind === "straight") addStraightSection(acc, spec);
    else addArcSection(acc, spec);
  }
  return acc.build();
}
