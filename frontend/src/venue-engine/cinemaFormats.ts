import type { ScreenSpec, Vec3, VenueConfig } from "../lib/types";

export type CinemaFormat =
  | "standard"
  | "imax"
  | "dolby"
  | "screenx"
  | "plf"
  | "recliner"
  | "4dx"
  | "boutique";

export const CINEMA_FORMAT_LABELS: Record<CinemaFormat, string> = {
  standard: "Standard",
  imax: "IMAX",
  dolby: "Dolby",
  screenx: "ScreenX",
  plf: "PLF",
  recliner: "Recliner",
  "4dx": "4DX",
  boutique: "Boutique",
};

/** Preserve imax -> dolby order on primary formats, then additional cinema hall categories. */
export const CINEMA_FORMAT_ORDER: CinemaFormat[] = [
  "standard",
  "imax",
  "dolby",
  "screenx",
  "plf",
  "recliner",
  "4dx",
  "boutique",
];

export interface FormatDimensions {
  label: string;
  size: string;
  note: string;
  width: number;
  height: number;
  centerY: number;
  curvature: number;
  aspectRatio: string;
  atmos: boolean;
  darkHouse: boolean;
  fxRig: boolean;
}

/**
 * Compute physically proportioned screen dimensions and acoustic/projection specs inside any
 * enclosed cinema hall so screens never intersect walls, ceilings, or side wall linings.
 */
export function cinemaFormatDimensions(config: VenueConfig, format: CinemaFormat): FormatDimensions {
  const baseScreen = config.screens[0];
  const halfW = config.enclosure.half_width;
  const roof = config.enclosure.roof_height;
  const innerWidth = Math.max(8, (halfW - 0.35) * 2);

  if (format === "imax") {
    const width = Math.min(22.2, halfW * 2 - 1.8);
    const height = Math.min(11.8, roof - 1.6);
    const centerY = Math.min(roof - 0.85 - height / 2, Math.max(height / 2 + 1.1, roof * 0.5));
    return {
      label: "IMAX-Style",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Steeply raked large-format curved 1.90:1 canvas (geometry-modelled, not IMAX-certified).",
      width,
      height,
      centerY,
      curvature: Math.min(1.1, width * 0.042),
      aspectRatio: "1.90:1",
      atmos: true,
      darkHouse: true,
      fxRig: false,
    };
  }

  if (format === "plf") {
    const width = Math.min(20.6, halfW * 2 - 2.2);
    const height = Math.min(9.8, roof - 2.1);
    const centerY = Math.min(roof - 1.2 - height / 2, Math.max(height / 2 + 1.2, roof * 0.46));
    return {
      label: "Premium Large Format",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Oversized curved PLF canvas with wide stadium sightlines and overhead surround array.",
      width,
      height,
      centerY,
      curvature: Math.min(0.85, width * 0.032),
      aspectRatio: "2.10:1",
      atmos: true,
      darkHouse: true,
      fxRig: false,
    };
  }

  if (format === "dolby") {
    const width = Math.min(21.0, halfW * 2 - 2.4);
    const height = Math.min(9.0, roof - 2.4);
    const centerY = Math.min(roof - 1.4 - height / 2, Math.max(height / 2 + 1.3, roof * 0.44));
    return {
      label: "Dolby Cinema",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Ultra-dark 2.39:1 scope masking with overhead surround pods (modelled layout, not certified).",
      width,
      height,
      centerY,
      curvature: Math.min(0.65, width * 0.025),
      aspectRatio: "2.39:1",
      atmos: true,
      darkHouse: true,
      fxRig: false,
    };
  }

  if (format === "screenx") {
    const width = Math.min(23.3, innerWidth);
    const height = Math.min(9.6, roof - 2.6);
    const centerY = Math.min(roof - 1.5 - height / 2, Math.max(height / 2 + 1.25, roof * 0.44));
    return {
      label: "ScreenX 270°",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m + side walls`,
      note: "Corner-to-corner front canvas extending flush along both acoustic side walls.",
      width,
      height,
      centerY,
      curvature: 0,
      aspectRatio: "2.39:1 + wings",
      atmos: true,
      darkHouse: true,
      fxRig: false,
    };
  }

  if (format === "recliner") {
    const width = Math.min(16.8, innerWidth - 2.2);
    const height = Math.min(7.6, roof - 2.8);
    const centerY = Math.min(roof - 1.5 - height / 2, Math.max(height / 2 + 1.3, 5.7));
    return {
      label: "Luxury Recliner",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Generous legroom & footrest lounge geometry with warm low-glare house trim.",
      width,
      height,
      centerY,
      curvature: Math.min(0.4, width * 0.02),
      aspectRatio: "2.21:1",
      atmos: true,
      darkHouse: false,
      fxRig: false,
    };
  }

  if (format === "4dx") {
    const width = Math.min(17.5, innerWidth - 1.8);
    const height = Math.min(8.2, roof - 2.6);
    const centerY = Math.min(roof - 1.4 - height / 2, Math.max(height / 2 + 1.3, 5.9));
    return {
      label: "4DX Motion",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Motion-bay seat rows paired with side-wall environmental effect gantries & clear aisles.",
      width,
      height,
      centerY,
      curvature: Math.min(0.35, width * 0.02),
      aspectRatio: "2.13:1",
      atmos: true,
      darkHouse: true,
      fxRig: true,
    };
  }

  if (format === "boutique") {
    const width = Math.min(13.2, innerWidth - 3.0);
    const height = Math.min(6.0, roof - 2.8);
    const centerY = Math.min(roof - 1.4 - height / 2, Math.max(height / 2 + 1.3, 5.4));
    return {
      label: "Boutique / Private",
      size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
      note: "Intimate private-screening proportions framed in warm acoustic drapery.",
      width,
      height,
      centerY,
      curvature: 0,
      aspectRatio: "2.20:1",
      atmos: false,
      darkHouse: false,
      fxRig: false,
    };
  }

  const width = baseScreen?.width ?? 16.0;
  const height = baseScreen?.height ?? 7.4;
  const centerY = baseScreen?.center[1] ?? Math.min(roof - height / 2 - 1.2, 5.8);
  return {
    label: "Standard 2D",
    size: `${width.toFixed(1)} × ${height.toFixed(1)} m`,
    note: "Curtain-framed multiplex screen on the auditorium centre axis.",
    width,
    height,
    centerY,
    curvature: baseScreen?.curvature ?? 0,
    aspectRatio: baseScreen?.aspect_ratio ?? "1.85:1 / 2.16:1",
    atmos: false,
    darkHouse: false,
    fxRig: false,
  };
}

/** Return an updated VenueConfig whose screens match the requested cinema format. */
export function applyCinemaFormat(config: VenueConfig, format: CinemaFormat): VenueConfig {
  if (config.type !== "cinema" || format === "standard" || config.screens.length === 0) {
    return config;
  }

  const dims = cinemaFormatDimensions(config, format);
  const halfW = config.enclosure.half_width;
  const halfD = config.enclosure.half_depth;

  const screens: ScreenSpec[] = config.screens.map((screen, index) => {
    if (index !== 0) return screen;
    return {
      ...screen,
      width: dims.width,
      height: dims.height,
      center: [screen.center[0], dims.centerY, screen.center[2]],
      label: dims.label,
      curvature: dims.curvature,
      aspect_ratio: dims.aspectRatio,
    };
  });

  if (format === "screenx" && screens[0]) {
    const main = screens[0];
    const sideLength = Math.min(18.0, halfD * 1.15);
    const sideX = halfW - 0.34;
    const sideCenterZ = main.center[2] + sideLength / 2;
    screens.push(
      {
        id: "screenx-left",
        label: "ScreenX Left",
        kind: "projection",
        center: [-sideX, main.center[1], sideCenterZ],
        width: sideLength,
        height: main.height,
        normal: [1, 0, 0],
      },
      {
        id: "screenx-right",
        label: "ScreenX Right",
        kind: "projection",
        center: [sideX, main.center[1], sideCenterZ],
        width: sideLength,
        height: main.height,
        normal: [-1, 0, 0],
      },
    );
  }

  return { ...config, screens };
}

export interface AcousticFixture {
  id: string;
  role: "front_lcr" | "subwoofer" | "side_surround" | "rear_surround" | "overhead_atmos";
  label: string;
  position: Vec3;
  aim: Vec3;
}

/**
 * Derive architectural speaker fixture positions inside an enclosed cinema hall.
 * Used for 3D hardware placement and the optional technical inspection overlay
 * (geometric layout representation, not acoustic impulse simulation).
 */
export function cinemaAcousticLayout(config: VenueConfig, includeAtmos = true): AcousticFixture[] {
  const screen = config.screens.find((s) => s.kind === "projection") ?? config.screens[0];
  if (!screen) return [];

  const halfW = config.enclosure.half_width;
  const halfD = config.enclosure.half_depth;
  const roof = config.enclosure.roof_height;
  const screenZ = screen.center[2];
  const centerTarget: Vec3 = [0, Math.min(3.5, roof * 0.32), 0];
  const fixtures: AcousticFixture[] = [];

  // Front L/C/R stage screen speakers sit behind the acoustically transparent screen; dual subs sit low beneath it.
  const frontX = Math.min(screen.width * 0.36, halfW - 1.4);
  for (const [id, x, label] of [
    ["front-left", -frontX, "Front L"],
    ["front-center", 0, "Front C"],
    ["front-right", frontX, "Front R"],
  ] as const) {
    fixtures.push({
      id,
      role: "front_lcr",
      label,
      position: [x, Math.max(2.0, screen.center[1] - screen.height * 0.12), screenZ - 0.38],
      aim: centerTarget,
    });
  }

  for (const [id, sign, label] of [
    ["sub-left", -1, "Sub L"],
    ["sub-right", 1, "Sub R"],
  ] as const) {
    fixtures.push({
      id,
      role: "subwoofer",
      label,
      position: [sign * Math.min(3.6, frontX * 0.55), 0.42, screenZ + 0.58],
      aim: centerTarget,
    });
  }

  const sideWings = config.screens.filter((s) => s.id.startsWith("screenx-"));
  const wingTop = sideWings.length > 0 ? Math.max(...sideWings.map((s) => s.center[1] + s.height / 2)) : 0;
  const surroundY =
    wingTop > 0
      ? Math.min(roof - 0.72, Math.max(5.0, wingTop + 0.55))
      : Math.min(roof - 1.2, Math.max(4.6, roof * 0.44));

  const depthSpan = Math.max(10, halfD * 2 - 2);
  const sideCount = Math.max(2, Math.floor(depthSpan / 6.0));
  for (let i = 0; i < sideCount; i += 1) {
    const z = screenZ + 3.4 + i * 5.6;
    if (z > halfD - 2.2) continue;
    fixtures.push(
      {
        id: `surr-l-${i}`,
        role: "side_surround",
        label: `Side L${i + 1}`,
        position: [-(halfW - 0.58), surroundY, z],
        aim: [0, 2.2, z],
      },
      {
        id: `surr-r-${i}`,
        role: "side_surround",
        label: `Side R${i + 1}`,
        position: [halfW - 0.58, surroundY, z],
        aim: [0, 2.2, z],
      },
    );
  }

  const rearSurroundY = Math.min(roof - 2.4, Math.max(4.6, roof * 0.46));
  const rearZ = halfD - 0.42;
  for (const [id, sign, label] of [
    ["rear-l", -1, "Rear Surr L"],
    ["rear-r", 1, "Rear Surr R"],
  ] as const) {
    fixtures.push({
      id,
      role: "rear_surround",
      label,
      position: [sign * Math.min(halfW * 0.46, 5.8), rearSurroundY, rearZ],
      aim: centerTarget,
    });
  }

  if (includeAtmos) {
    const atmosX = halfW * 0.34;
    const atmosY = roof - 0.48;
    const zs = [-halfD * 0.32, 0.0, halfD * 0.32];
    zs.forEach((z, idx) => {
      fixtures.push(
        {
          id: `atmos-l-${idx}`,
          role: "overhead_atmos",
          label: `Overhead L${idx + 1}`,
          position: [-atmosX, atmosY, z],
          aim: [-atmosX * 0.35, 1.8, z - 1.2],
        },
        {
          id: `atmos-r-${idx}`,
          role: "overhead_atmos",
          label: `Overhead R${idx + 1}`,
          position: [atmosX, atmosY, z],
          aim: [atmosX * 0.35, 1.8, z - 1.2],
        },
      );
    });
  }

  return fixtures;
}

export interface CinemaAuditoriumTemplate {
  key: CinemaFormat;
  label: string;
  summary: string;
  config: VenueConfig;
}

/** Eight distinct procedural cinema hall presets ready for admin customization. */
export function cinemaAuditoriumTemplates(): CinemaAuditoriumTemplate[] {
  const makeHall = (opts: {
    key: CinemaFormat;
    label: string;
    summary: string;
    halfW: number;
    halfD: number;
    roof: number;
    screenW: number;
    screenH: number;
    screenY: number;
    curvature: number;
    aspect: string;
    pitch: number;
    rowDepth: number;
    rowRise: number;
    tier: string;
    sideTier?: string;
    cRows: number;
    cSeats: number;
    sRows: number;
    sSeats: number;
    wingScreens?: boolean;
  }): CinemaAuditoriumTemplate => {
    const aisleGap = 1.45;
    const centreHalf = (opts.cSeats * opts.pitch) / 2;
    const sideHalf = (opts.sSeats * opts.pitch) / 2;
    const sideX = opts.sSeats > 0 ? Number((centreHalf + aisleGap + sideHalf).toFixed(2)) : 0;
    const frontZ = Number((-opts.halfD * 0.36).toFixed(2));
    const screenZ = Number((-opts.halfD + 0.85).toFixed(2));
    const screens: ScreenSpec[] = [
      {
        id: "screen-1",
        label: opts.label,
        kind: "projection",
        center: [0, opts.screenY, screenZ],
        width: opts.screenW,
        height: opts.screenH,
        normal: [0, 0, 1],
        curvature: opts.curvature,
        aspect_ratio: opts.aspect,
      },
    ];
    if (opts.wingScreens) {
      const sideLen = Math.min(18, opts.halfD * 1.15);
      screens.push(
        {
          id: "screenx-left",
          label: "ScreenX Left",
          kind: "projection",
          center: [-(opts.halfW - 0.34), opts.screenY, screenZ + sideLen / 2],
          width: sideLen,
          height: opts.screenH,
          normal: [1, 0, 0],
        },
        {
          id: "screenx-right",
          label: "ScreenX Right",
          kind: "projection",
          center: [opts.halfW - 0.34, opts.screenY, screenZ + sideLen / 2],
          width: sideLen,
          height: opts.screenH,
          normal: [-1, 0, 0],
        },
      );
    }

    const sections: VenueConfig["levels"][number]["sections"] = [];
    if (opts.sSeats > 0) {
      sections.push({
        code: "L",
        name: "Left block",
        tier: opts.sideTier ?? opts.tier,
        layout: { kind: "straight", origin: [-sideX, frontZ + 0.4], angle: 0 },
        rows: opts.sRows,
        seats_per_row: opts.sSeats,
        aisles_after: [],
        seat_pitch: opts.pitch,
        row_depth: opts.rowDepth,
        row_rise: opts.rowRise,
        elevation: 0.35,
        accessible: [{ row: opts.sRows, ordinals: [1] }],
      });
    }
    sections.push({
      code: "C",
      name: "Centre block",
      tier: opts.tier,
      layout: { kind: "straight", origin: [0, frontZ], angle: 0 },
      rows: opts.cRows,
      seats_per_row: opts.cSeats,
      aisles_after: [],
      seat_pitch: opts.pitch,
      row_depth: opts.rowDepth,
      row_rise: opts.rowRise,
      elevation: 0.35,
      accessible: [{ row: opts.cRows, ordinals: opts.cSeats >= 4 ? [1, opts.cSeats] : [1] }],
    });
    if (opts.sSeats > 0) {
      sections.push({
        code: "R",
        name: "Right block",
        tier: opts.sideTier ?? opts.tier,
        layout: { kind: "straight", origin: [sideX, frontZ + 0.4], angle: 0 },
        rows: opts.sRows,
        seats_per_row: opts.sSeats,
        aisles_after: [],
        seat_pitch: opts.pitch,
        row_depth: opts.rowDepth,
        row_rise: opts.rowRise,
        elevation: 0.35,
        accessible: [{ row: opts.sRows, ordinals: [opts.sSeats] }],
      });
    }

    return {
      key: opts.key,
      label: opts.label,
      summary: opts.summary,
      config: {
        schema_version: "1.0",
        type: "cinema",
        units: "meters",
        dimensions: { width: opts.halfW * 2, depth: opts.halfD * 2, height: opts.roof },
        screens,
        levels: [{ id: "stalls", name: "Auditorium", elevation: 0.35, sections }],
        obstructions: [],
        enclosure: {
          shape: "rect",
          half_width: opts.halfW,
          half_depth: opts.halfD,
          wall_height: opts.roof - 0.6,
          roof: true,
          roof_height: opts.roof,
          shell_color: "#161a22",
        },
        notes: opts.summary,
      } as VenueConfig,
    };
  };

  return [
    makeHall({
      key: "standard",
      label: "Standard Multiplex",
      summary: "24×30 m enclosed auditorium, 16.0×7.4 m framed screen, 284 seats across 3 blocks.",
      halfW: 12, halfD: 15, roof: 14.4, screenW: 16.0, screenH: 7.4, screenY: 5.8,
      curvature: 0, aspect: "2.16:1", pitch: 0.78, rowDepth: 1.15, rowRise: 0.38,
      tier: "premium", sideTier: "standard", cRows: 14, cSeats: 10, sRows: 12, sSeats: 6,
    }),
    makeHall({
      key: "plf",
      label: "Premium Large Format (PLF)",
      summary: "26×32 m PLF hall, curved 21.5×10.2 m screen, Atmos rig, recliner centre seats.",
      halfW: 13, halfD: 16, roof: 15.2, screenW: 21.5, screenH: 10.2, screenY: 6.8,
      curvature: 0.65, aspect: "2.11:1", pitch: 0.82, rowDepth: 1.24, rowRise: 0.42,
      tier: "recliner", sideTier: "premium", cRows: 13, cSeats: 10, sRows: 12, sSeats: 6,
    }),
    makeHall({
      key: "imax",
      label: "IMAX-Style Steep Stadium",
      summary: "26×32 m towering hall, curved 23.0×12.2 m 1.89:1 canvas, steep stadium rake.",
      halfW: 13, halfD: 16, roof: 16.0, screenW: 23.0, screenH: 12.2, screenY: 7.8,
      curvature: 0.95, aspect: "1.89:1", pitch: 0.8, rowDepth: 1.18, rowRise: 0.46,
      tier: "premium", sideTier: "standard", cRows: 14, cSeats: 11, sRows: 12, sSeats: 6,
    }),
    makeHall({
      key: "dolby",
      label: "Dolby-Style Scope Hall",
      summary: "25×31 m matte dark enclosure, curved 21.6×9.0 m 2.39:1 screen, Atmos pods.",
      halfW: 12.5, halfD: 15.5, roof: 14.4, screenW: 21.6, screenH: 9.0, screenY: 6.3,
      curvature: 0.5, aspect: "2.39:1", pitch: 0.82, rowDepth: 1.24, rowRise: 0.4,
      tier: "recliner", sideTier: "premium", cRows: 13, cSeats: 10, sRows: 11, sSeats: 5,
    }),
    makeHall({
      key: "recliner",
      label: "Luxury Recliner Lounge",
      summary: "22×28 m wide-pitch VIP leather recliner lounge with 1.50 m row depth & footrests.",
      halfW: 11, halfD: 14, roof: 11.8, screenW: 16.8, screenH: 7.6, screenY: 5.4,
      curvature: 0.35, aspect: "2.21:1", pitch: 0.94, rowDepth: 1.5, rowRise: 0.42,
      tier: "vip", sideTier: "recliner", cRows: 8, cSeats: 8, sRows: 7, sSeats: 4,
    }),
    makeHall({
      key: "4dx",
      label: "4DX-Style Motion Hall",
      summary: "22×28 m motion-pod auditorium with extra aisle & row safety clearance.",
      halfW: 11, halfD: 14, roof: 12.6, screenW: 17.4, screenH: 8.2, screenY: 5.8,
      curvature: 0.35, aspect: "2.12:1", pitch: 0.84, rowDepth: 1.38, rowRise: 0.42,
      tier: "recliner", sideTier: "recliner", cRows: 9, cSeats: 8, sRows: 8, sSeats: 4,
    }),
    makeHall({
      key: "screenx",
      label: "ScreenX 270° Auditorium",
      summary: "24×30 m flush side-wall projection hall with corner-to-corner 270° wrap canvas.",
      halfW: 12, halfD: 15, roof: 14.4, screenW: 23.3, screenH: 9.6, screenY: 6.2,
      curvature: 0, aspect: "2.39:1 + wings", pitch: 0.78, rowDepth: 1.16, rowRise: 0.38,
      tier: "premium", sideTier: "standard", cRows: 13, cSeats: 10, sRows: 12, sSeats: 6,
      wingScreens: true,
    }),
    makeHall({
      key: "boutique",
      label: "Boutique Private Cinema",
      summary: "14×18 m intimate luxury screening suite with VIP leather recliners.",
      halfW: 7, halfD: 9, roof: 8.4, screenW: 10.8, screenH: 5.0, screenY: 4.1,
      curvature: 0, aspect: "2.16:1", pitch: 0.94, rowDepth: 1.48, rowRise: 0.38,
      tier: "vip", cRows: 5, cSeats: 8, sRows: 0, sSeats: 0,
    }),
  ];
}
