import { describe, expect, it } from "vitest";

import { stadiumSeatGeometry, buildSeatModelGeometries, seatModelKind, type SeatModelGeometries } from "./seatGeometry";

function dispose(geometries: SeatModelGeometries) {
  geometries.upholstery.dispose();
  geometries.shell.dispose();
  geometries.hardware.dispose();
  geometries.cupholders.dispose();
}

describe("manufactured seat model geometry", () => {
  it("keeps the stadium shell under 50 triangles and within the seat pitch", () => {
    const shell = stadiumSeatGeometry();
    expect(shell.index!.count / 3).toBeLessThan(50);
    expect(shell.boundingBox!.max.x).toBeLessThan(0.25);
    expect(shell.boundingBox!.max.y).toBeGreaterThan(0.9);
    expect(shell.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
    shell.dispose();
  });

  it.each(["concert", "theatre", "premium"] as const)("keeps %s overview geometry lighter and selectable", kind => {
    const detailed = buildSeatModelGeometries(kind);
    const overview = buildSeatModelGeometries(kind, true);
    const vertices = (model: SeatModelGeometries) =>
      Object.values(model).reduce((sum, part) => sum + part.getAttribute("position").count, 0);
    expect(vertices(overview)).toBeLessThan(vertices(detailed));
    expect(overview.upholstery.boundingBox!.max.y).toBeGreaterThan(0.9);
    for (const part of Object.values(overview)) {
      expect(part.getAttribute("position").count).toBeGreaterThan(0);
      expect(part.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
    }
    dispose(detailed);
    dispose(overview);
  });

  it("builds padded surfaces, a shaped shell, metal supports, and cupholder interiors", () => {
    const model = buildSeatModelGeometries("standard");
    model.upholstery.computeBoundingBox();

    expect(model.upholstery.boundingBox).not.toBeNull();
    expect(model.upholstery.boundingBox!.max.x - model.upholstery.boundingBox!.min.x).toBeGreaterThan(0.4);
    expect(model.upholstery.boundingBox!.max.y).toBeGreaterThan(0.9);
    expect(model.shell.getAttribute("position").count).toBeGreaterThan(500);
    expect(model.hardware.getAttribute("position").count).toBeGreaterThan(200);
    expect(model.cupholders.getAttribute("position").count).toBeGreaterThan(100);

    dispose(model);
  });

  it("makes the accessible and recliner silhouettes wider and longer than the standard chair", () => {
    const standard = buildSeatModelGeometries("standard");
    const accessible = buildSeatModelGeometries("accessible");
    const recliner = buildSeatModelGeometries("recliner");
    const vip = buildSeatModelGeometries("vip");
    standard.upholstery.computeBoundingBox();
    accessible.upholstery.computeBoundingBox();
    recliner.upholstery.computeBoundingBox();
    vip.upholstery.computeBoundingBox();

    expect(accessible.upholstery.boundingBox!.max.x - accessible.upholstery.boundingBox!.min.x)
      .toBeGreaterThan(standard.upholstery.boundingBox!.max.x - standard.upholstery.boundingBox!.min.x);
    expect(recliner.upholstery.boundingBox!.max.z).toBeGreaterThan(standard.upholstery.boundingBox!.max.z + 0.15);
    expect(vip.upholstery.boundingBox!.max.x - vip.upholstery.boundingBox!.min.x)
      .toBeGreaterThan(recliner.upholstery.boundingBox!.max.x - recliner.upholstery.boundingBox!.min.x);
    expect(vip.upholstery.boundingBox!.max.y).toBeGreaterThan(recliner.upholstery.boundingBox!.max.y);

    dispose(standard);
    dispose(accessible);
    dispose(recliner);
    dispose(vip);
  });

  it("assigns models from venue type, tier, and accessibility", () => {
    expect(seatModelKind({ tier: "standard", priceKey: "standard", accessible: false }, "cinema")).toBe("standard");
    expect(seatModelKind({ tier: "premium", priceKey: "premium", accessible: false }, "cinema")).toBe("premium");
    expect(seatModelKind({ tier: "luxury", priceKey: "luxury", accessible: false }, "cinema")).toBe("recliner");
    expect(seatModelKind({ tier: "vip", priceKey: "vip", accessible: false }, "cinema")).toBe("vip");
    expect(seatModelKind({ tier: "standard", priceKey: "standard", accessible: false }, "theatre")).toBe("theatre");
    expect(seatModelKind({ tier: "standard", priceKey: "standard", accessible: false }, "arena")).toBe("concert");
    expect(seatModelKind({ tier: "standard", priceKey: "standard", accessible: true }, "cinema")).toBe("accessible");
  });
});
