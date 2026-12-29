import { describe, expect, it } from "vitest";

import type { VenueConfig } from "../lib/types";
import {
  applyCinemaFormat,
  cinemaAcousticLayout,
  cinemaAuditoriumTemplates,
  cinemaFormatDimensions,
} from "./cinemaFormats";

const grandCinema = {
  schema_version: "1.0",
  type: "cinema",
  units: "meters",
  dimensions: { width: 24, depth: 30, height: 14 },
  screens: [
    {
      id: "screen-1",
      label: "Screen 1",
      kind: "projection",
      center: [0, 5.8, -14.2],
      width: 16.0,
      height: 7.4,
      normal: [0, 0, 1],
    },
  ],
  levels: [],
  obstructions: [],
  enclosure: {
    shape: "rect",
    half_width: 12.0,
    half_depth: 15.0,
    wall_height: 13.8,
    roof: true,
    roof_height: 14.4,
    shell_color: "#1b1f27",
  },
} as unknown as VenueConfig;

describe("cinemaFormats", () => {
  it("sizes IMAX inside hall bounds with tall large-format proportions", () => {
    const imax = applyCinemaFormat(grandCinema, "imax");
    const main = imax.screens[0];
    expect(main.width).toBeCloseTo(22.2, 1);
    expect(main.height).toBeCloseTo(11.8, 1);
    expect(main.width / main.height).toBeCloseTo(1.88, 1);
    expect(main.width / 2).toBeLessThan(grandCinema.enclosure.half_width);
    expect(main.center[1] + main.height / 2).toBeLessThan(grandCinema.enclosure.roof_height);
  });

  it("places ScreenX side wings flush inside walls and aligned edge-to-edge with the front screen", () => {
    const sx = applyCinemaFormat(grandCinema, "screenx");
    expect(sx.screens).toHaveLength(3);
    const [front, left, right] = sx.screens;

    // Side wings must sit strictly inside acoustic WallLining (half_width - 0.31)
    expect(Math.abs(left.center[0])).toBeLessThan(grandCinema.enclosure.half_width - 0.31);
    expect(Math.abs(right.center[0])).toBeLessThan(grandCinema.enclosure.half_width - 0.31);

    // Same top and bottom horizon as the front screen
    expect(left.center[1]).toBe(front.center[1]);
    expect(right.center[1]).toBe(front.center[1]);
    expect(left.height).toBe(front.height);
    expect(right.height).toBe(front.height);

    // Front edge of both side screens meets the front screen plane z = -14.2 cleanly
    expect(left.center[2] - left.width / 2).toBeCloseTo(front.center[2], 3);
    expect(right.center[2] - right.width / 2).toBeCloseTo(front.center[2], 3);
  });

  it("shares identical dimension labels for DecisionLadder and ExplorePage", () => {
    const dolbyDims = cinemaFormatDimensions(grandCinema, "dolby");
    const dolbyCfg = applyCinemaFormat(grandCinema, "dolby");
    expect(dolbyCfg.screens[0].width).toBe(dolbyDims.width);
    expect(dolbyCfg.screens[0].height).toBe(dolbyDims.height);
    expect(dolbyCfg.screens[0].center[1]).toBe(dolbyDims.centerY);
  });

  it("derives complete LCR, subwoofers, surround, rear, and Atmos overhead fixtures", () => {
    const atmosSpeakers = cinemaAcousticLayout(grandCinema, true);
    const roles = new Set(atmosSpeakers.map((f) => f.role));
    expect(roles.has("front_lcr")).toBe(true);
    expect(roles.has("subwoofer")).toBe(true);
    expect(roles.has("side_surround")).toBe(true);
    expect(roles.has("rear_surround")).toBe(true);
    expect(roles.has("overhead_atmos")).toBe(true);
    for (const speaker of atmosSpeakers) {
      expect(Math.abs(speaker.position[0])).toBeLessThan(grandCinema.enclosure.half_width);
      expect(speaker.position[1]).toBeGreaterThan(0);
      expect(speaker.position[1]).toBeLessThan(grandCinema.enclosure.roof_height);
    }
  });

  it("provides all eight distinct cinema auditorium category templates", () => {
    const templates = cinemaAuditoriumTemplates();
    expect(templates.map((t) => t.key)).toEqual([
      "standard",
      "plf",
      "imax",
      "dolby",
      "recliner",
      "4dx",
      "screenx",
      "boutique",
    ]);
    const recliner = templates.find((t) => t.key === "recliner")!;
    const imax = templates.find((t) => t.key === "imax")!;
    expect(recliner.config.levels[0].sections[0].tier).not.toBe("standard");
    expect(recliner.config.levels[0].sections[0].row_depth).toBeGreaterThan(1.4);
    expect(imax.config.screens[0].curvature).toBeGreaterThan(0.5);
  });
});
