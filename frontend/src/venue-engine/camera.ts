import type { Seat, Vec3, VenueConfig } from "../lib/types";

/** Seated eye height above the seat's floor elevation, in metres. Matches the backend. */
export const EYE_HEIGHT = 1.15;

export const SEAT_VIEW_FOV = 62;
export const MIN_SEAT_FOV = 20;
export const MAX_SEAT_FOV = 74;
export const MAX_LOOK_PITCH = 1.15; // radians, about +/-66 degrees

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
}

export function hasFieldWithScoreboard(config: VenueConfig): boolean {
  return !!config.field && !config.stage && config.screens[0]?.kind === "scoreboard";
}

/** Primary point the audience looks at (stage centre, screen centre or field centre). */
export function focusPoint(config: VenueConfig): Vec3 {
  // Previously saved stadiums inherited the first scoreboard as the default focus.
  if (config.field && hasFieldWithScoreboard(config) &&
      (!config.focus || config.focus.every((v, i) => v === config.screens[0].center[i]))) {
    return [config.field.center[0], 0.8, config.field.center[1]];
  }
  if (config.focus) return config.focus;
  if (config.stage) {
    const [x, y, z] = config.stage.center;
    return [x, y + config.stage.height + (config.stage.focus_height ?? 1), z];
  }
  if (config.screens.length > 0) return config.screens[0].center;
  if (config.field) return [config.field.center[0], 0.8, config.field.center[1]];
  return [0, 1, 0];
}

/** Camera position of a seated viewer: seat floor coordinate plus seated eye height. */
export function eyePosition(seat: Pick<Seat, "x" | "y" | "z">): Vec3 {
  return [seat.x, seat.y + EYE_HEIGHT, seat.z];
}

/**
 * Yaw and pitch that make a Three.js camera (default -Z forward, Euler order YXZ)
 * look from `from` toward `to`. yaw = camera.rotation.y, pitch = camera.rotation.x.
 */
export function lookAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const horizontal = Math.hypot(dx, dz);
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.max(horizontal, 1e-6)),
  };
}

/** Initial free-look angles for a seat: toward the stage, screen or field. */
export function seatViewAngles(seat: Pick<Seat, "x" | "y" | "z">, config: VenueConfig): { yaw: number; pitch: number } {
  return lookAngles(eyePosition(seat), focusPoint(config));
}

export function clampPitch(pitch: number): number {
  return Math.max(-MAX_LOOK_PITCH, Math.min(MAX_LOOK_PITCH, pitch));
}

export function clampFov(fov: number): number {
  return Math.max(MIN_SEAT_FOV, Math.min(MAX_SEAT_FOV, fov));
}

/**
 * Default overview camera. Roofed venues use an interior wide shot from the back
 * of the house; open venues use an elevated exterior three-quarter view.
 */
export function overviewPose(config: VenueConfig): CameraPose {
  const enclosure = config.enclosure;
  const focus = focusPoint(config);
  if (config.type === "theatre" && enclosure.roof) {
    return {
      position: [0, enclosure.roof_height * 0.88, enclosure.half_depth * 0.91],
      target: [focus[0], focus[1] * 1.25, focus[2]],
      fov: 51,
    };
  }
  if (config.type === "cinema" && enclosure.roof) {
    return {
      position: [0, enclosure.roof_height * 0.72, enclosure.half_depth * 0.89],
      target: [focus[0], focus[1] * 0.68, focus[2]],
      fov: 58,
    };
  }
  if (enclosure.roof) {
    return {
      position: [
        focus[0] * 0.3,
        enclosure.roof_height * 0.82,
        Math.min(enclosure.half_depth * 0.9, enclosure.half_depth - 0.6),
      ],
      target: [focus[0] * 0.55, Math.max(1, focus[1] * 0.5), focus[2] * 0.3],
      fov: 50,
    };
  }
  const span = Math.max(enclosure.half_width, enclosure.half_depth);
  if (config.type === "stadium") {
    return { position: [span * 0.48, span * 1.23, span * 1.46], target: [0, 3, 0], fov: 59 };
  }
  return {
    position: [0, span * 0.55, span * 1.95],
    target: [0, 1, 0],
    fov: 40,
  };
}

/** Exterior foyer view for a cinema with a configured projection screen. */
export function cinemaAxis(config: VenueConfig) {
  const screen = config.screens.find((item) => item.kind === "projection") ?? config.screens[0];
  if (!screen) return null;
  const length = Math.hypot(screen.normal[0], screen.normal[2]) || 1;
  const dx = screen.normal[0] / length;
  const dz = screen.normal[2] / length;
  const bounds = config.enclosure;
  const exits = [
    dx > 0.001 ? (bounds.half_width - screen.center[0]) / dx : Infinity,
    dx < -0.001 ? (-bounds.half_width - screen.center[0]) / dx : Infinity,
    dz > 0.001 ? (bounds.half_depth - screen.center[2]) / dz : Infinity,
    dz < -0.001 ? (-bounds.half_depth - screen.center[2]) / dz : Infinity,
  ].filter((value) => value > 0);
  const depth = Math.min(...exits);
  if (!Number.isFinite(depth)) return null;
  return { screen, depth, dx, dz };
}

export function exteriorPose(config: VenueConfig): CameraPose {
  const axis = cinemaAxis(config);
  if (!axis) return overviewPose(config);
  const { screen, dx, dz, depth } = axis;
  const bounds = config.enclosure;
  const distance = Math.max(10, bounds.half_width * 1.72);
  const foyerEnd = [screen.center[0] + dx * (depth + 7.4), screen.center[2] + dz * (depth + 7.4)];
  return {
    position: [foyerEnd[0] + dx * distance + dz * 2.5, 4.9, foyerEnd[1] + dz * distance - dx * 2.5],
    target: [foyerEnd[0], Math.min(3.2, bounds.wall_height * 0.46), foyerEnd[1]],
    fov: 48,
  };
}

export interface OrbitLimits {
  minDistance: number;
  maxDistance: number;
  maxPolarAngle: number;
}

export type CinemaCameraPreset = "overview" | "rear" | "front" | "technical";

/** Compute the stepped floor/terrace elevation beneath (x, z) for straight sections. */
export function terraceElevationAt(config: VenueConfig, x: number, z: number): number {
  let maxY = 0;
  for (const level of config.levels) {
    for (const spec of level.sections) {
      if (spec.disabled || spec.layout.kind !== "straight") continue;
      const pitch = spec.seat_pitch ?? 0.64;
      const rowDepth = spec.row_depth ?? 0.95;
      const rowRise = spec.row_rise ?? 0.36;
      const aisleWidth = spec.aisle_width ?? 1.3;
      const aisles = spec.aisles_after?.length ?? 0;
      const halfSpan = (spec.seats_per_row * pitch + aisles * aisleWidth) / 2 + 0.3;
      const [ox, oz] = spec.layout.origin;
      const heading = (spec.layout.angle * Math.PI) / 180;
      const fx = Math.sin(heading);
      const fz = -Math.cos(heading);
      const rx = Math.cos(heading);
      const rz = Math.sin(heading);
      const dx = x - ox;
      const dz = z - oz;
      const rightProj = dx * rx + dz * rz;
      const backProj = -(dx * fx + dz * fz);
      if (Math.abs(rightProj) <= halfSpan && backProj >= -0.6 && backProj <= spec.rows * rowDepth + 0.4) {
        const rowFloat = Math.max(0, Math.min(spec.rows - 1, backProj / rowDepth));
        const y = (spec.elevation ?? 0) + rowFloat * rowRise;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxY;
}

/** Named interior camera viewpoints strictly inside an enclosed cinema auditorium. */
export function cinemaPresetPose(config: VenueConfig, preset: CinemaCameraPreset): CameraPose {
  if (preset === "overview") return overviewPose(config);
  const enclosure = config.enclosure;
  const focus = focusPoint(config);
  const screenZ = config.screens[0]?.center[2] ?? -(enclosure.half_depth - 0.85);
  const maxSectionY = Math.max(
    1.8,
    ...config.levels.flatMap((lvl) =>
      lvl.sections.filter((s) => !s.disabled).map((s) => (s.elevation ?? 0) + (s.rows - 1) * (s.row_rise ?? 0.36)),
    ),
  );

  if (preset === "rear") {
    return {
      position: [0, Math.min(enclosure.roof_height - 1.2, maxSectionY + 1.85), enclosure.half_depth - 1.25],
      target: [focus[0], focus[1] * 0.92, focus[2]],
      fov: 56,
    };
  }
  if (preset === "front") {
    const frontZ = Math.min(screenZ + 2.6, -(enclosure.half_depth * 0.48));
    return {
      position: [0, Math.min(enclosure.roof_height * 0.35, 2.3), Math.max(-(enclosure.half_depth - 2.1), frontZ)],
      target: [0, Math.min(enclosure.roof_height * 0.56, maxSectionY * 0.72 + 1.6), enclosure.half_depth - 1.0],
      fov: 64,
    };
  }
  // Technical: front-quarter high interior shot revealing Atmos pods, LCR subs, and projector cone.
  return {
    position: [
      Math.max(2.0, enclosure.half_width - 1.9),
      Math.min(enclosure.roof_height - 1.35, enclosure.roof_height * 0.74),
      -(enclosure.half_depth * 0.42),
    ],
    target: [0, Math.min(enclosure.roof_height * 0.36, 4.2), 1.5],
    fov: 60,
  };
}

/** Distance kept between the orbit camera and the walls / roof of a roofed venue. */
export const ENCLOSURE_MARGIN = 1.2;

/**
 * Orbit limits. Open venues may be viewed from far outside. Roofed venues stay in the room:
 * the orbit radius is bounded around the distance of the house overview, so zooming out
 * cannot push the camera through the walls or the roof.
 */
export function orbitLimits(config: VenueConfig): OrbitLimits {
  const span = Math.max(config.enclosure.half_width, config.enclosure.half_depth);
  if (config.enclosure.roof) {
    const pose = overviewPose(config);
    const start = Math.hypot(
      pose.position[0] - pose.target[0],
      pose.position[1] - pose.target[1],
      pose.position[2] - pose.target[2],
    );
    const room = Math.min(
      config.enclosure.half_width - Math.abs(pose.target[0]),
      config.enclosure.half_depth - Math.abs(pose.target[2]),
    );
    return {
      minDistance: Math.max(1.5, span * 0.05),
      maxDistance: Math.max(start * 1.12, Math.min(start * 1.35, room)),
      maxPolarAngle: Math.PI * 0.47,
    };
  }
  return {
    minDistance: Math.max(2, span * 0.05),
    maxDistance: span * 3.4,
    maxPolarAngle: Math.PI * 0.495,
  };
}

/**
 * Clamp a camera position so it stays inside a roofed venue: inside the oval, round or
 * rectangular footprint, above the floor and below the roof. Open venues are returned as is.
 */
export function clampToEnclosure(config: VenueConfig, position: Vec3, margin = ENCLOSURE_MARGIN): Vec3 {
  const enclosure = config.enclosure;
  if (!enclosure.roof) return position;
  let [x, y, z] = position;
  const rx = Math.max(0.5, enclosure.half_width - margin);
  const rz = Math.max(0.5, enclosure.half_depth - margin);
  if (enclosure.shape === "oval" || enclosure.shape === "bowl") {
    const scale = (x / rx) ** 2 + (z / rz) ** 2;
    if (scale > 1) {
      const k = 1 / Math.sqrt(scale);
      x *= k;
      z *= k;
    }
  } else {
    x = Math.max(-rx, Math.min(rx, x));
    z = Math.max(-rz, Math.min(rz, z));
  }
  const ceiling = Math.max(1.5, enclosure.roof_height - 1);
  const floorClearance = config.type === "cinema" ? Math.max(1, terraceElevationAt(config, x, z) + 0.75) : 1;
  y = Math.max(floorClearance, Math.min(ceiling, y));
  return [x, y, z];
}
