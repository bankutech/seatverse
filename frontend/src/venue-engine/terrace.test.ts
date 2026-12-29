import { describe, expect, it } from "vitest";
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";

import type { SectionLayout, VenueConfig } from "../lib/types";
import { cinemaAxis, exteriorPose } from "./camera";
import { buildTerraceGeometry } from "./terrace";

function room(layout: SectionLayout) {
  return {
    type: "cinema",
    levels: [{ sections: [{ layout, rows: 2, row_depth: 1, row_rise: 0.3, elevation: 0.25, seats_per_row: 10 }] }],
    enclosure: { half_width: 9, half_depth: 10, roof_height: 8, wall_height: 7.5, roof: true },
    screens: [{ kind: "projection", center: [0, 4, -9], normal: [0, 0, 1] }],
  } as VenueConfig;
}

describe("venue surfaces", () => {
  it("keeps a curved deck directly under the middle and ends of each row", () => {
    const geometry = buildTerraceGeometry(room({kind: "arc", center: [0, 0], inner_radius: 40, start_angle: -30, end_angle: 30}))!;
    const deck = new Mesh(geometry, new MeshBasicMaterial());
    for (const angle of [-0.51, 0.01, 0.51]) {
      const ray = new Raycaster(new Vector3(Math.sin(angle) * 41, 3, -Math.cos(angle) * 41), new Vector3(0, -1, 0));
      expect(ray.intersectObject(deck)[0]?.point.y).toBeCloseTo(0.55);
    }
    geometry.dispose();
    deck.material.dispose();
  });

  it("keeps the walking side of straight rows facing up and supplies carpet UVs", () => {
    const geometry = buildTerraceGeometry(room({ kind: "straight", origin: [0, 0], angle: 0 }))!;
    const deck = new Mesh(geometry, new MeshBasicMaterial());
    const ray = new Raycaster(new Vector3(0, 3, 0), new Vector3(0, -1, 0));
    expect(ray.intersectObject(deck)[0]?.point.y).toBeCloseTo(0.25);
    expect(geometry.attributes.uv.count).toBe(geometry.attributes.position.count);
    geometry.dispose();
    deck.material.dispose();
  });

  it("aims the outdoor camera at the lobby beyond the back wall", () => {
    const config = room({ kind: "straight", origin: [0, 0], angle: 0 });
    expect(cinemaAxis(config)?.depth).toBe(19);
    const pose = exteriorPose(config);
    expect(pose.target[2]).toBeCloseTo(17.4);
    expect(pose.position[2]).toBeGreaterThan(pose.target[2]);
  });
});
