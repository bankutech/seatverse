import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VenueConfig } from "../lib/types";
import { activeSections } from "../venue-engine/terrace";
import { paintedSurface, textile, useSurface } from "./surfaces";
import type { SceneLighting } from "./lighting";

// One repeating bay of fluted acoustic lining, with a concealed amber wall wash.
function acousticBay() {
  return paintedSurface(256, 768, ctx => {
    const wash = ctx.createLinearGradient(0, 0, 0, 768);
    for (const [p, c] of [[0, "#130f1c"], [0.14, "#392737"], [0.39, "#874534"], [0.6, "#321b29"], [1, "#120f1a"]] as const) wash.addColorStop(p, c);
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 256, 768);
    for (let x = 0; x < 256; x += 12) {
      ctx.fillStyle = "#07051085";
      ctx.fillRect(x, 0, 5, 768);
      ctx.fillStyle = "#ffc18330";
      ctx.fillRect(x + 5, 0, 1, 768);
    }
    const strip = ctx.createLinearGradient(0, 0, 140, 0);
    strip.addColorStop(0, "#ffca7a");
    strip.addColorStop(0.08, "#e6773077");
    strip.addColorStop(1, "#dc4c0d00");
    ctx.fillStyle = strip;
    ctx.fillRect(0, 92, 140, 530);
    ctx.fillStyle = "#ffdc97";
    ctx.fillRect(0, 92, 3, 530);
    ctx.fillStyle = "#100f18";
    ctx.fillRect(0, 620, 256, 148);
    ctx.fillStyle = "#b47648";
    ctx.fillRect(0, 620, 256, 4);
  });
}

export function WallLining({ halfWidth, roof, depth, lighting }: { halfWidth: number; roof: number; depth: number; lighting: SceneLighting }) {
  const map = useSurface(acousticBay);
  const bays = Math.max(3, Math.round(depth / 2.25));
  const power = { inspection: 1, open: 0.9, preshow: 0.65, screening: 0.22, emergency: 0.1 }[lighting];
  return <>
    {[-1, 1].map(side => <group key={side}>
      {Array.from({length: bays}, (_, i) => <mesh key={i} position={[side * (halfWidth - 0.31), roof / 2, (i + 0.5) * depth / bays]} rotation-y={-side * Math.PI / 2}>
        <planeGeometry args={[depth / bays, roof]} />
        <meshBasicMaterial map={map} color={[power, power, power]} toneMapped={false} />
      </mesh>)}
      <mesh position={[side * (halfWidth - 0.4), roof - 0.12, depth / 2]}>
        <boxGeometry args={[0.045, 0.04, depth]} />
        <meshBasicMaterial color={lighting === "screening" ? "#3a2415" : "#ffca78"} toneMapped={false} />
      </mesh>
    </group>)}
  </>;
}

function drapery(width: number, height: number) {
  const geo = new THREE.PlaneGeometry(width, height, Math.max(40, Math.ceil(width * 32)), 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const phase = x * 18 + Math.sin(x * 4 + y * 0.45) * 0.28;
    pos.setZ(i, (Math.cos(phase) * 0.11 + Math.sin(2 * phase) * 0.024) * (1 - y / height * 0.3));
  }
  geo.computeVertexNormals();
  return geo;
}

export function Curtains({ opening, span, height }: { opening: number; span: number; height: number }) {
  const width = Math.max(0.1, (span - opening) / 2);
  const curtain = useMemo(() => drapery(width, height), [width, height]);
  useEffect(() => () => curtain.dispose(), [curtain]);
  if (span <= opening) return null;
  return <>
    {[-1, 1].map(side => <mesh key={side} geometry={curtain} position={[side * (opening + width) / 2, height / 2, 0.3]}>
      <meshStandardMaterial color="#8a162b" roughness={0.74} side={THREE.DoubleSide} />
    </mesh>)}
  </>;
}

// Fill the walking gaps between adjacent straight banks. All treads and all lamps
// use just two draw calls, regardless of row count.
export function cinemaSteps(config: VenueConfig) {
  const banks = activeSections(config).flatMap(({spec}) => {
    const l = spec.layout;
    if (l.kind !== "straight" || l.angle !== 0) return [];
    const half = (spec.seats_per_row * (spec.seat_pitch ?? 0.56) + (spec.aisles_after?.length ?? 0) * (spec.aisle_width ?? 1.3)) / 2 + 0.12;
    return [{ spec, left: l.origin[0] - half, right: l.origin[0] + half, z: l.origin[1] }];
  }).sort((a, b) => a.left - b.left);
  const carpet: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [];
  const add = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, w: number, h: number, d: number) =>
    parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const wall = config.enclosure.half_width - 0.33;
  for (let gap = 0; gap <= banks.length && banks.length; gap++) {
    const left = banks[gap - 1], right = banks[gap];
    const a = left?.right ?? -wall, b = right?.left ?? wall;
    if (b - a < 0.2 || b - a > 2.8) continue;
    const bank = !right || (left && left.spec.rows >= right.spec.rows) ? left : right;
    const { spec, z } = bank;
    const depth = spec.row_depth ?? 0.92;
    const rise = spec.row_rise ?? 0.36;
    for (let i = 0; i < spec.rows * 2; i++) {
      const y = (spec.elevation ?? 0) + (i - 1) * rise / 2;
      if (y < 0.01) continue;
      const front = z - 0.46 + i * depth / 2;
      add(carpet, (a + b) / 2, y / 2, front + depth / 4, b - a, y, depth / 2);
      for (const x of [a + 0.055, b - 0.055]) add(lamps, x, y + 0.006, front + 0.07, 0.025, 0.012, 0.13);
    }
  }
  const join = (parts: THREE.BufferGeometry[]) => {
    const merged = parts.length ? mergeGeometries(parts) : null;
    parts.forEach(part => part.dispose());
    return merged;
  };
  return { steps: join(carpet), lights: join(lamps) };
}

export function AisleSteps({ config, lighting }: {config: VenueConfig; lighting: SceneLighting}) {
  const { steps, lights } = useMemo(() => cinemaSteps(config), [config]);
  const map = useSurface(textile);
  useEffect(() => () => { steps?.dispose(); lights?.dispose(); }, [steps, lights]);
  return <>
    {steps && <mesh geometry={steps}><meshStandardMaterial color="#70303b" map={map} roughness={0.98} /></mesh>}
    {lights && <mesh geometry={lights}><meshBasicMaterial toneMapped={false} color={lighting === "emergency" ? "#77ffb3" : "#ffd48d"} /></mesh>}
  </>;
}
