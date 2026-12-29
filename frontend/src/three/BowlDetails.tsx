import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VenueConfig } from "../lib/types";
import { activeSections } from "../venue-engine/terrace";
import { paintedSurface, useSurface } from "./surfaces";

function ribbon() {
  return paintedSurface(2048, 96, ctx => {
    const gradient = ctx.createLinearGradient(0, 0, 2048, 0);
    gradient.addColorStop(0, "#52306c");
    gradient.addColorStop(0.5, "#131425");
    gradient.addColorStop(1, "#52306c");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2048, 96);
    ctx.fillStyle = "#ac7865";
    ctx.fillRect(0, 0, 2048, 4);
    ctx.fillRect(0, 92, 2048, 4);
    ctx.fillStyle = "#ffdfa7";
    ctx.font = "bold 58px Georgia";
    ctx.textAlign = "center";
    for (const x of [512, 1536]) ctx.fillText("S E A T V E R S E", x, 68);
  });
}

// Follow the same per-row aisle widths and angular pitch as the inventory.
export function BowlDetails({config}: {config: VenueConfig}) {
  const map = useSurface(ribbon);
  const { fascias, lamps } = useMemo(() => {
    const bands: THREE.BufferGeometry[] = [];
    const markers: number[] = [];
    for (const {spec} of activeSections(config)) {
      const layout = spec.layout;
      if (layout.kind === "straight") continue;
      const [cx, cz] = layout.center;
      const start = THREE.MathUtils.degToRad(layout.start_angle);
      const span = THREE.MathUtils.degToRad(layout.end_angle - layout.start_angle);
      const depth = spec.row_depth ?? 0.92;
      const elevation = spec.elevation ?? 0;
      if (elevation > 1) {
        const radius = layout.inner_radius - depth / 2 - 0.025;
        const band = new THREE.CylinderGeometry(radius, radius, 0.82, Math.ceil(span * 30), 1, true, Math.PI - start - span, span);
        // Text is read from the inside of the cylindrical fascia.
        const uv = band.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
        band.translate(cx, elevation - 0.46, cz);
        bands.push(band);
      }
      const aisles = spec.aisles_after ?? [];
      for (let row = 0; row < spec.rows; row++) {
        const radius = layout.inner_radius + row * depth;
        const gap = (spec.aisle_width ?? 1.3) / radius;
        const pitch = (span - aisles.length * gap) / spec.seats_per_row;
        const y = elevation + row * (spec.row_rise ?? 0.36) + 0.026;
        aisles.forEach((ordinal, i) => {
          for (const edge of [0.12, 0.88]) {
            const a = start + (i + edge) * gap + ordinal * pitch;
            markers.push(cx + radius * Math.sin(a), y, cz - radius * Math.cos(a));
          }
        });
      }
    }
    const fascias = bands.length ? mergeGeometries(bands) : null;
    bands.forEach(band => band.dispose());
    const lamps = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(markers, 3));
    return { fascias, lamps };
  }, [config]);
  useEffect(() => () => { fascias?.dispose(); lamps.dispose(); }, [fascias, lamps]);
  return <>
    {fascias && <mesh geometry={fascias}>
      <meshBasicMaterial map={map} side={THREE.BackSide} toneMapped={false} />
    </mesh>}
    <points geometry={lamps}>
      <pointsMaterial size={0.22} color="#ffc377" toneMapped={false} />
    </points>
  </>;
}

export function turf() {
  return paintedSurface(1024, 1024, ctx => {
    const pixels = ctx.createImageData(1024, 1024);
    let seed = 117;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = seed * 16807 % 2147483647;
      const stripe = Math.floor(i / 4 / 1024 / 52) % 2;
      const shade = seed % 33 + stripe * 12;
      pixels.data[i] = 52 + shade;
      pixels.data[i + 1] = 104 + shade;
      pixels.data[i + 2] = 38 + shade;
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  });
}
