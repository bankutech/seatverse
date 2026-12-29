import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { Seat, VenueType } from "../lib/types";

export type SeatModelKind = "standard" | "premium" | "recliner" | "vip" | "theatre" | "concert" | "accessible" | "transfer";

export interface SeatModelGeometries {
  upholstery: THREE.BufferGeometry;
  shell: THREE.BufferGeometry;
  hardware: THREE.BufferGeometry;
  cupholders: THREE.BufferGeometry;
}

interface SeatStyle {
  width: number;
  cushionDepth: number;
  cushionThickness: number;
  backWidth: number;
  backHeight: number;
  backDepth: number;
  backTilt: number;
  armOffset: number;
  armLength: number;
  seatY: number;
  backY: number;
  reclines: boolean;
}

const STYLES: Record<SeatModelKind, SeatStyle> = {
  standard: { width: 0.48, cushionDepth: 0.42, cushionThickness: 0.12, backWidth: 0.45, backHeight: 0.48, backDepth: 0.12, backTilt: -0.14, armOffset: 0.265, armLength: 0.34, seatY: 0.48, backY: 0.76, reclines: false },
  premium: { width: 0.52, cushionDepth: 0.45, cushionThickness: 0.15, backWidth: 0.48, backHeight: 0.53, backDepth: 0.15, backTilt: -0.16, armOffset: 0.29, armLength: 0.36, seatY: 0.49, backY: 0.78, reclines: false },
  recliner: { width: 0.58, cushionDepth: 0.48, cushionThickness: 0.17, backWidth: 0.54, backHeight: 0.57, backDepth: 0.17, backTilt: -0.24, armOffset: 0.32, armLength: 0.4, seatY: 0.5, backY: 0.8, reclines: true },
  vip: { width: 0.68, cushionDepth: 0.53, cushionThickness: 0.2, backWidth: 0.63, backHeight: 0.66, backDepth: 0.2, backTilt: -0.29, armOffset: 0.375, armLength: 0.44, seatY: 0.52, backY: 0.84, reclines: true },
  theatre: { width: 0.46, cushionDepth: 0.4, cushionThickness: 0.12, backWidth: 0.44, backHeight: 0.52, backDepth: 0.12, backTilt: -0.1, armOffset: 0.255, armLength: 0.32, seatY: 0.47, backY: 0.75, reclines: false },
  concert: { width: 0.46, cushionDepth: 0.39, cushionThickness: 0.1, backWidth: 0.43, backHeight: 0.43, backDepth: 0.1, backTilt: -0.12, armOffset: 0.255, armLength: 0.31, seatY: 0.46, backY: 0.71, reclines: false },
  transfer: { width: 0.46, cushionDepth: 0.4, cushionThickness: 0.115, backWidth: 0.435, backHeight: 0.49, backDepth: 0.12, backTilt: -0.1, armOffset: 0.25, armLength: 0.33, seatY: 0.47, backY: 0.74, reclines: false },
  accessible: { width: 0.59, cushionDepth: 0.45, cushionThickness: 0.15, backWidth: 0.55, backHeight: 0.52, backDepth: 0.14, backTilt: -0.12, armOffset: 0.335, armLength: 0.35, seatY: 0.49, backY: 0.77, reclines: false },
};

/** Inset plate on the rear shell, just above the lumbar curve. */
export function backPlate(kind: SeatModelKind) {
  const style = STYLES[kind];
  const h = style.backHeight * 0.21;
  const y = style.backY - 0.005 + h * Math.cos(style.backTilt) + 0.035 * Math.sin(style.backTilt);
  const z = -0.285 + h * Math.sin(style.backTilt) - 0.035 * Math.cos(style.backTilt);
  return new THREE.PlaneGeometry(0.156, 0.064).rotateY(Math.PI).rotateX(style.backTilt).translate(0, y, z);
}

export function seatModelKind(seat: Pick<Seat, "tier" | "priceKey" | "accessible">, venueType: VenueType): SeatModelKind {
  if (seat.accessible) return "accessible";
  const tier = `${seat.tier} ${seat.priceKey}`.toLowerCase();
  if (/vip/.test(tier)) return "vip";
  if (/luxury|reclin/.test(tier)) return "recliner";
  if (/premium|plus/.test(tier)) return "premium";
  if (venueType === "theatre") return "theatre";
  if (venueType === "arena" || venueType === "stadium") return "concert";
  return "standard";
}

function geometryFromGrids(front: number[][][], back: number[][][], widthSegments: number, heightSegments: number, reverseFront = false): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const addGrid = (grid: number[][][], reverse: boolean): number[][] => {
    const indexGrid: number[][] = [];
    const first = positions.length / 3;
    for (let row = 0; row <= heightSegments; row += 1) {
      const indexRow: number[] = [];
      for (let col = 0; col <= widthSegments; col += 1) {
        const point = grid[row][col];
        const index = first + row * (widthSegments + 1) + col;
        positions.push(point[0], point[1], point[2]);
        uvs.push(col / widthSegments, row / heightSegments);
        indexRow.push(index);
      }
      indexGrid.push(indexRow);
    }
    for (let row = 0; row < heightSegments; row += 1) {
      for (let col = 0; col < widthSegments; col += 1) {
        const a = indexGrid[row][col];
        const b = indexGrid[row][col + 1];
        const c = indexGrid[row + 1][col + 1];
        const d = indexGrid[row + 1][col];
        if (reverse) indices.push(a, d, b, b, d, c);
        else indices.push(a, b, d, b, c, d);
      }
    }
    return indexGrid;
  };

  const frontIndices = addGrid(front, reverseFront);
  const backIndices = addGrid(back, !reverseFront);
  const perimeter: [number, number][] = [];
  const frontOffset = frontIndices[0][0];
  for (let col = 0; col < widthSegments; col += 1) perimeter.push([frontIndices[0][col], frontIndices[0][col + 1]]);
  for (let row = 0; row < heightSegments; row += 1) perimeter.push([frontIndices[row][widthSegments], frontIndices[row + 1][widthSegments]]);
  for (let col = widthSegments; col > 0; col -= 1) perimeter.push([frontIndices[heightSegments][col], frontIndices[heightSegments][col - 1]]);
  for (let row = heightSegments; row > 0; row -= 1) perimeter.push([frontIndices[row][0], frontIndices[row - 1][0]]);
  for (const [from, to] of perimeter) {
    const frontFrom = from;
    const frontTo = to;
    const fromOffset = from - frontOffset;
    const toOffset = to - frontOffset;
    const backFrom = backIndices[Math.floor(fromOffset / (widthSegments + 1))][fromOffset % (widthSegments + 1)];
    const backTo = backIndices[Math.floor(toOffset / (widthSegments + 1))][toOffset % (widthSegments + 1)];
    if (reverseFront) indices.push(frontFrom, frontTo, backFrom, backFrom, frontTo, backTo);
    else indices.push(frontFrom, backFrom, frontTo, backFrom, backTo, frontTo);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function paddedBackrest(style: SeatStyle, width: number, height: number, thickness: number, centerY: number, centerZ: number, widthSegments: number, heightSegments: number): THREE.BufferGeometry {
  const front: number[][][] = [];
  const back: number[][][] = [];
  const tilt = style.backTilt;
  const rotate = (x: number, y: number, z: number): number[] => {
    const relativeY = y - centerY;
    const relativeZ = z - centerZ;
    return [x, centerY + relativeY * Math.cos(tilt) - relativeZ * Math.sin(tilt), centerZ + relativeY * Math.sin(tilt) + relativeZ * Math.cos(tilt)];
  };
  for (let row = 0; row <= heightSegments; row += 1) {
    const v = row / heightSegments;
    const frontRow: number[][] = [];
    const backRow: number[][] = [];
    for (let col = 0; col <= widthSegments; col += 1) {
      const u = (col / widthSegments) * 2 - 1;
      const capT = Math.min(1, Math.max(0, (v - 0.7) / 0.3));
      const cap = capT * capT * (3 - 2 * capT);
      const edgeT = Math.min(1, Math.max(0, (Math.abs(u) - 0.58) / 0.42));
      const edge = edgeT * edgeT * (3 - 2 * edgeT);
      const widthFactor = 1 - 0.035 * v ** 3 - 0.025 * Math.abs(u) ** 8 - 0.105 * cap * edge;
      const x = u * width * 0.5 * widthFactor;
      const y = centerY + (v - 0.5) * height + 0.028 * (1 - u * u) * v ** 8;
      const shoulder = 0.014 * Math.sin(Math.PI * v);
      const edgeRoll = 0.023 * (Math.abs(u) ** 8 + (2 * v - 1) ** 8);
      const seam = 0.009 * Math.exp(-(((Math.abs(u) - 0.67) / 0.08) ** 2));
      const contour = 0.034 * (1 - u * u) + shoulder - edgeRoll - seam;
      frontRow.push(rotate(x, y, centerZ + thickness * 0.5 + contour));
      backRow.push(rotate(x, y, centerZ - thickness * 0.5 + 0.01 * u * u + edgeRoll * 0.6));
    }
    front.push(frontRow);
    back.push(backRow);
  }
  return geometryFromGrids(front, back, widthSegments, heightSegments);
}

function paddedCushion(width: number, depth: number, thickness: number, centerY: number, centerZ: number, widthSegments: number, depthSegments: number, frontSlope = 0.024): THREE.BufferGeometry {
  const top: number[][][] = [];
  const bottom: number[][][] = [];
  for (let row = 0; row <= depthSegments; row += 1) {
    const v = row / depthSegments;
    const zNormalized = v * 2 - 1;
      const widthFactor = 0.88 + 0.12 * Math.sin(Math.PI * v) ** 0.65;
    const topRow: number[][] = [];
    const bottomRow: number[][] = [];
    for (let col = 0; col <= widthSegments; col += 1) {
      const u = (col / widthSegments) * 2 - 1;
      const x = u * width * 0.5 * widthFactor;
      const z = centerZ + zNormalized * depth * 0.5;
      const crown = 0.026 * (1 - u * u) * (1 - zNormalized * zNormalized) - 0.018 * (u ** 8 + zNormalized ** 8);
      topRow.push([x, centerY + thickness * 0.5 + crown - frontSlope * v, z]);
      bottomRow.push([x, centerY - thickness * 0.5, z]);
    }
    top.push(topRow);
    bottom.push(bottomRow);
  }
  return geometryFromGrids(top, bottom, widthSegments, depthSegments, true);
}

function roundedFootPlate(width: number, depth: number): THREE.BufferGeometry {
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const radius = Math.min(0.07, halfWidth * 0.3, halfDepth * 0.35);
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth + radius, -halfDepth);
  shape.lineTo(halfWidth - radius, -halfDepth);
  shape.quadraticCurveTo(halfWidth, -halfDepth, halfWidth, -halfDepth + radius);
  shape.lineTo(halfWidth, halfDepth - radius);
  shape.quadraticCurveTo(halfWidth, halfDepth, halfWidth - radius, halfDepth);
  shape.lineTo(-halfWidth + radius, halfDepth);
  shape.quadraticCurveTo(-halfWidth, halfDepth, -halfWidth, halfDepth - radius);
  shape.lineTo(-halfWidth, -halfDepth + radius);
  shape.quadraticCurveTo(-halfWidth, -halfDepth, -halfWidth + radius, -halfDepth);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: 4 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0.067, 0);
  return geometry;
}

function armrest(x: number, length: number, theatre: boolean, lowDetail: boolean): THREE.BufferGeometry {
  const width = theatre ? 0.078 : 0.095;
  const half = width / 2;
  const radius = Math.min(0.024, half * 0.45);
  const bottom = 0.585;
  const top = 0.685;
  const shape = new THREE.Shape();
  shape.moveTo(-half + radius, bottom);
  shape.lineTo(half - radius, bottom);
  shape.quadraticCurveTo(half, bottom, half, bottom + radius);
  shape.lineTo(half, top - radius);
  shape.quadraticCurveTo(half, top, half - radius, top);
  shape.lineTo(-half + radius, top);
  shape.quadraticCurveTo(-half, top, -half, top - radius);
  shape.lineTo(-half, bottom + radius);
  shape.quadraticCurveTo(-half, bottom, -half + radius, bottom);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: true, bevelSegments: lowDetail ? 1 : 2, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: lowDetail ? 4 : 8 });
  geometry.translate(x, 0, -length * 0.44);
  return geometry;
}

function supportTube(points: THREE.Vector3[], radius: number, segments = 12): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, segments, radius, 6, false);
}

function combine(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = parts.map((part) => part.index ? part.toNonIndexed() : part);
  const result = mergeGeometries(nonIndexed, false);
  nonIndexed.forEach((part, index) => {
    if (part !== parts[index]) part.dispose();
  });
  parts.forEach((part) => part.dispose());
  if (!result) throw new Error("Could not combine seat model geometry.");
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

/** One continuous moulding follows the lip, pan, lumbar bend and back.
 * Standard stadium seats are only a few pixels across in the aerial view. */
export function stadiumSeatGeometry() {
  const profile = [
    [0.21, 0.41, 0.19],
    [0.18, 0.46, 0.225],
    [-0.11, 0.45, 0.225],
    [-0.18, 0.52, 0.225],
    [-0.20, 0.81, 0.216],
    [-0.21, 0.91, 0.19],
  ];
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  profile.forEach(([z, y, width], row) => {
    for (let col = 0; col <= 4; col++) {
      const t = col / 2 - 1;
      const roll = t * t;
      const i = row * 5 + col;
      positions.push(width * t, y + (row < 3 ? 0.029 : row === 5 ? -0.04 : 0) * roll, z + (row > 2 ? 0.045 : 0) * roll);
      uvs.push(col / 4, row / (profile.length - 1));
      if (col < 4 && row < profile.length - 1) indices.push(i, i + 1, i + 5, i + 1, i + 6, i + 5);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

export function buildSeatModelGeometries(kind: SeatModelKind, lowDetail = false): SeatModelGeometries {
  const style = STYLES[kind];
  const widthSegments = lowDetail ? kind === "theatre" ? 8 : 4 : 12;
  const heightSegments = lowDetail ? kind === "theatre" ? 6 : 3 : 10;
  const tubeSegments = lowDetail ? 6 : 12;
  if (kind === "accessible") {
    const segs = lowDetail ? 4 : 8;
    const bayPad = new RoundedBoxGeometry(0.84, 0.032, 1.12, lowDetail ? 1 : 2, 0.012);
    bayPad.translate(0, 0.02, 0.06);
    const rearDockPad = paddedCushion(0.66, 0.09, 0.34, 0.46, -0.44, segs, Math.max(3, segs - 2), 0);
    const entryApron = new THREE.BoxGeometry(0.88, 0.016, 0.16);
    entryApron.rotateX(0.11);
    entryApron.translate(0, 0.012, 0.65);
    const curbL = new RoundedBoxGeometry(0.048, 0.055, 1.06, 1, 0.012);
    curbL.translate(-0.445, 0.032, 0.06);
    const curbR = new RoundedBoxGeometry(0.048, 0.055, 1.06, 1, 0.012);
    curbR.translate(0.445, 0.032, 0.06);
    const railPad = new RoundedBoxGeometry(0.06, 0.052, 0.56, lowDetail ? 1 : 2, 0.02);
    railPad.translate(0.445, 0.68, -0.06);
    const railFrontPost = supportTube(
      [new THREE.Vector3(0.445, 0.66, 0.16), new THREE.Vector3(0.445, 0.34, 0.16), new THREE.Vector3(0.445, 0.04, 0.16)],
      0.018,
      tubeSegments,
    );
    const railRearPost = supportTube(
      [new THREE.Vector3(0.445, 0.66, -0.28), new THREE.Vector3(0.445, 0.34, -0.28), new THREE.Vector3(0.445, 0.04, -0.28)],
      0.018,
      tubeSegments,
    );
    const dockFrame = new THREE.BoxGeometry(0.72, 0.045, 0.045);
    dockFrame.translate(0, 0.25, -0.47);
    const cupRing = new THREE.TorusGeometry(0.043, 0.006, lowDetail ? 5 : 8, lowDetail ? 12 : 18);
    cupRing.rotateX(-Math.PI / 2);
    cupRing.translate(0.445, 0.708, 0.15);
    const cupBase = new THREE.CircleGeometry(0.034, lowDetail ? 10 : 14);
    cupBase.rotateX(-Math.PI / 2);
    cupBase.translate(0.445, 0.706, 0.15);
    return {
      upholstery: combine([bayPad, rearDockPad]),
      shell: combine([curbL, curbR, railPad]),
      hardware: combine([entryApron, railFrontPost, railRearPost, dockFrame]),
      cupholders: combine([cupRing, cupBase]),
    };
  }
  const cushion = paddedCushion(style.width, style.cushionDepth, style.cushionThickness, style.seatY, 0.025, widthSegments, heightSegments);
  const back = paddedBackrest(style, style.backWidth, style.backHeight, style.backDepth, style.backY, -0.2, widthSegments, heightSegments);
  const upholsteryParts = [cushion, back];
  // A compact, open-sided seat where the supplied pitch cannot contain a full bay.
  if (kind === "transfer") {
    const post = new THREE.CylinderGeometry(0.04, 0.07, 0.42, 10).translate(0, 0.21, 0);
    const base = new THREE.CylinderGeometry(0.126, 0.13, 0.023, 12).translate(0, 0.012, 0);
    const support = new RoundedBoxGeometry(0.036, 0.24, 0.065, 1, 0.012).translate(-0.222, 0.51, -0.075);
    const arm = new RoundedBoxGeometry(0.058, 0.062, 0.32, 2, 0.018).translate(-0.222, 0.64, 0);
    const shell = paddedBackrest(style, 0.45, 0.49, 0.058, 0.74, -0.28, widthSegments, heightSegments);
    return {
      upholstery: combine(upholsteryParts),
      shell: combine([shell, arm]),
      hardware: combine([post, base, support]),
      cupholders: new THREE.CircleGeometry(0.022, 12).rotateX(-Math.PI / 2).translate(-0.222, 0.672, 0.096),
    };
  }
  // Distant rows share the curved profile. Avoid replicating tiny bolts and cup rims tens of thousands of times.
  if (lowDetail) {
    const bar = (x: number, y: number) => (kind === "theatre"
      ? new RoundedBoxGeometry(0.075, 0.085, style.armLength, 1, 0.029)
      : new THREE.BoxGeometry(0.065, 0.065, style.armLength)).translate(x, y, 0);
    return {
      upholstery: combine(upholsteryParts),
      shell: combine([-1, 1].flatMap(side => [
        bar(side * style.armOffset, 0.63),
        new THREE.CylinderGeometry(0.019, 0.022, 0.22, 5).translate(side * style.armOffset, 0.51, -0.06),
        new THREE.BoxGeometry(style.armOffset, 0.034, 0.043).translate(side * style.armOffset / 2, 0.403, -0.06),
      ])),
      hardware: new THREE.CylinderGeometry(0.045, 0.095, 0.42, 5).translate(0, 0.21, 0),
      cupholders: combine([-1, 1].map(side => new THREE.CircleGeometry(0.03, 6).rotateX(-Math.PI / 2).translate(side * style.armOffset, kind === "theatre" ? 0.674 : 0.664, 0.08))),
    };
  }
  const shellParts = [
    paddedBackrest(style, style.backWidth * 1.045, style.backHeight * 1.02, 0.065, style.backY - 0.005, -0.285, widthSegments, heightSegments),
    armrest(-style.armOffset, style.armLength, kind === "theatre", lowDetail),
    armrest(style.armOffset, style.armLength, kind === "theatre", lowDetail),
    supportTube([new THREE.Vector3(-style.armOffset, 0.58, -0.08), new THREE.Vector3(-style.armOffset, 0.3, -0.04), new THREE.Vector3(-style.armOffset, 0.12, 0.02)], 0.018, tubeSegments),
    supportTube([new THREE.Vector3(style.armOffset, 0.58, -0.08), new THREE.Vector3(style.armOffset, 0.3, -0.04), new THREE.Vector3(style.armOffset, 0.12, 0.02)], 0.018, tubeSegments),
  ];
  const hardwareParts: THREE.BufferGeometry[] = [
    roundedFootPlate(style.width * 0.92, 0.29),
    new THREE.CylinderGeometry(0.036, 0.048, 0.12, lowDetail ? 8 : 14).translate(0, 0.06, 0.02),
    supportTube([new THREE.Vector3(-0.18, 0.39, -0.16), new THREE.Vector3(-0.2, 0.3, -0.12), new THREE.Vector3(-0.2, 0.11, -0.02)], 0.023, tubeSegments),
    supportTube([new THREE.Vector3(0.18, 0.39, -0.16), new THREE.Vector3(0.2, 0.3, -0.12), new THREE.Vector3(0.2, 0.11, -0.02)], 0.023, tubeSegments),
    supportTube([new THREE.Vector3(-0.2, 0.11, -0.02), new THREE.Vector3(0, 0.1, 0.08), new THREE.Vector3(0.2, 0.11, -0.02)], 0.018, tubeSegments),
  ];
  for (const side of [-1, 1]) {
    const pivot = new THREE.CylinderGeometry(0.047, 0.047, 0.03, lowDetail ? 10 : 16);
    pivot.rotateZ(Math.PI / 2);
    pivot.translate(side * (style.width * 0.36), style.seatY - 0.025, -0.145);
    hardwareParts.push(pivot);
    const bumper = new THREE.CylinderGeometry(0.04, 0.04, 0.035, 10);
    bumper.rotateZ(Math.PI / 2);
    bumper.translate(side * style.width * 0.4, 0.092, -0.06);
    shellParts.push(bumper);
  }

  if (kind === "premium") {
    upholsteryParts.push(paddedCushion(style.backWidth * 0.74, 0.12, 0.065, style.backY - 0.11, -0.07, widthSegments, Math.max(3, heightSegments - 2), 0));
  }
  if (kind === "vip") {
    upholsteryParts.push(paddedCushion(style.backWidth * 0.82, 0.16, 0.085, style.backY + 0.105, -0.085, widthSegments, Math.max(3, heightSegments - 2), 0));
  }
  if (kind === "theatre") {
    for (const side of [-1, 1]) {
      shellParts.push(new RoundedBoxGeometry(0.032, 0.36, 0.36, 2, 0.012).translate(side * (style.armOffset + 0.01), 0.32, -0.04));
    }
  }
  if (style.reclines) {
    upholsteryParts.push(paddedCushion(style.width * 0.88, 0.25, 0.105, 0.32, 0.38, widthSegments, Math.max(3, heightSegments - 2), 0.012));
    for (const side of [-1, 1]) {
      shellParts.push(new RoundedBoxGeometry(0.06, 0.34, 0.44, 2, 0.02).translate(side * (style.width * 0.46), 0.28, -0.02));
    }
    hardwareParts.push(supportTube([new THREE.Vector3(-0.19, 0.18, 0.14), new THREE.Vector3(-0.19, 0.26, 0.32), new THREE.Vector3(-0.19, 0.27, 0.48)], 0.015, tubeSegments));
    hardwareParts.push(supportTube([new THREE.Vector3(0.19, 0.18, 0.14), new THREE.Vector3(0.19, 0.26, 0.32), new THREE.Vector3(0.19, 0.27, 0.48)], 0.015, tubeSegments));
  }

  const cupholderParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * style.armOffset;
    const ring = new THREE.TorusGeometry(0.043, 0.006, lowDetail ? 5 : 8, lowDetail ? 14 : 20);
    ring.rotateX(-Math.PI / 2);
    ring.translate(x, 0.699, 0.08);
    cupholderParts.push(ring);
    const cupWall = new THREE.CylinderGeometry(0.041, 0.034, 0.08, lowDetail ? 10 : 14, 1, true);
    cupWall.translate(x, 0.632, 0.08);
    cupholderParts.push(cupWall);
    const cupBase = new THREE.CircleGeometry(0.034, lowDetail ? 10 : 14);
    cupBase.rotateX(-Math.PI / 2);
    cupBase.translate(x, 0.698, 0.08);
    cupholderParts.push(cupBase);
  }

  return {
    upholstery: combine(upholsteryParts),
    shell: combine(shellParts),
    hardware: combine(hardwareParts),
    cupholders: combine(cupholderParts),
  };
}
