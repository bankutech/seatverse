import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";

import type { StageSpec, VenueConfig } from "../lib/types";
import { Curtains } from "./HouseDetails";
import { paintedSurface, softLight, useSurface } from "./surfaces";

function acousticWood() {
  const map = paintedSurface(256, 768, ctx => {
    const wash = ctx.createLinearGradient(0, 0, 0, 768);
    wash.addColorStop(0, "#2d1d1e");
    wash.addColorStop(0.22, "#98674a");
    wash.addColorStop(0.56, "#623829");
    wash.addColorStop(1, "#1a151a");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 256, 768);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = "#0c070bb3";
      ctx.fillRect(i * 16, 0, 6, 768);
      ctx.fillStyle = "#f8ac6773";
      ctx.fillRect(i * 16 + 6, 0, 2, 768);
    }
    ctx.fillStyle = "#ffc386";
    ctx.fillRect(0, 85, 256, 3);
    ctx.fillRect(0, 668, 256, 3);
  });
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = 11;
  return map;
}

function theatreWall() {
  const map = paintedSurface(512, 768, ctx => {
    ctx.fillStyle = "#21111d";
    ctx.fillRect(0, 0, 512, 768);
    for (const offset of [8, 32, 43]) {
      ctx.lineWidth = offset === 32 ? 7 : 2;
      ctx.strokeStyle = "#855031";
      ctx.strokeRect(offset, 70 + offset, 512 - offset * 2, 570 - offset * 2);
    }
    const halo = ctx.createRadialGradient(256, 345, 0, 256, 345, 250);
    halo.addColorStop(0, "#ffd687");
    halo.addColorStop(0.1, "#f89235b0");
    halo.addColorStop(0.5, "#c44e142d");
    halo.addColorStop(1, "#78250f00");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 512, 768);
    ctx.fillStyle = "#fff1b4";
    ctx.fillRect(252, 305, 8, 80);
    for (const y of [30, 46, 660, 674]) {
      ctx.fillStyle = "#975a36";
      ctx.fillRect(0, y, 512, 6);
    }
  });
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = 7;
  return map;
}

function stageWindow() {
  return paintedSurface(768, 512, ctx => {
    const sunset = ctx.createLinearGradient(0, 0, 0, 512);
    sunset.addColorStop(0, "#0d1733");
    sunset.addColorStop(0.5, "#587ea1");
    sunset.addColorStop(0.72, "#f59964");
    sunset.addColorStop(1, "#632842");
    ctx.fillStyle = sunset;
    ctx.fillRect(0, 0, 768, 512);
    ctx.beginPath();
    ctx.fillStyle = "#fff5d6";
    ctx.arc(540, 174, 48, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 20; i++) {
      const y = 312 + 48 * Math.sin(i * 12.91) + 27 * Math.cos(i * 4);
      ctx.fillStyle = "#1d1a2d";
      ctx.fillRect(i * 40, y, 42, 512);
      ctx.fillStyle = "#ffbe6f";
      for (let j = 0; j < 12; j++) {
        if (Math.sin(i + j * 7) > 0.28) ctx.fillRect(i * 40 + 7 + (j % 2) * 16, y + Math.floor(j / 2) * 22 + 12, 5, 10);
      }
    }
  });
}

function LectureStage() {
  return <group position={[-2.8, 0, 0.56]}>
    <RoundedBox args={[0.88, 0.09, 0.62]} position={[0, 0.045, 0]} radius={0.03}>
      <meshStandardMaterial color="#242937" metalness={0.45} />
    </RoundedBox>
    <mesh position={[0, 0.6, 0]} rotation-z={-0.07}>
      <cylinderGeometry args={[0.32, 0.21, 1.08, 28]} />
      <meshStandardMaterial color="#9e5631" roughness={0.76} />
    </mesh>
    <RoundedBox args={[0.92, 0.08, 0.62]} position={[0, 1.15, 0]} rotation-x={0.15} radius={0.035}>
      <meshStandardMaterial color="#413438" />
    </RoundedBox>
    <mesh position={[0.23, 1.32, 0.06]} rotation-x={0.39}>
      <cylinderGeometry args={[0.012, 0.012, 0.34, 8]} />
      <meshStandardMaterial color="#10131b" />
    </mesh>
    <mesh position={[0.23, 1.48, 0.13]}>
      <sphereGeometry args={[0.04, 12, 8]} />
      <meshStandardMaterial color="#27272a" />
    </mesh>
  </group>;
}

function TheatreSet() {
  const window = useSurface(stageWindow);
  const glow = useSurface(softLight);
  return <>
    <group position={[0, 3.15, -3.12]}>
      <mesh>
        <planeGeometry args={[7.2, 4.8]} />
        <meshBasicMaterial map={window} toneMapped={false} />
      </mesh>
      {[-3.6, -2.7, -1.8, -0.9, 0, 0.9, 1.8, 2.7, 3.6].map(x =>
        <mesh key={x} position={[x, 0, 0.05]}>
          <boxGeometry args={[x % 1.8 === 0 ? 0.13 : 0.046, 4.94, 0.12]} />
          <meshStandardMaterial color="#241926" />
        </mesh>
      )}
      {[-2.4, -1.2, 0, 1.2, 2.4].map(y =>
        <mesh key={y} position={[0, y, 0.06]}>
          <boxGeometry args={[7.42, Math.abs(y) === 2.4 ? 0.18 : 0.04, 0.14]} />
          <meshStandardMaterial color="#241926" />
        </mesh>
      )}
    </group>
    <group position={[-2.55, 0, -0.15]}>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.022, 0.04, 1.4, 16]} />
        <meshStandardMaterial color="#ad7b44" metalness={0.47} />
      </mesh>
      <mesh position={[0, 0.045, 0]}>
        <cylinderGeometry args={[0.16, 0.27, 0.09, 24]} />
        <meshStandardMaterial color="#533527" />
      </mesh>
      <mesh position={[0, 1.55, 0]}>
        <cylinderGeometry args={[0.22, 0.4, 0.44, 28, 1, true]} />
        <meshBasicMaterial color="#ffe5a8" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <sprite position={[0, 1.55, 0.4]} scale={[3, 3, 1]}>
        <spriteMaterial map={glow} depthWrite={false} color="#ffa13f" blending={THREE.AdditiveBlending} />
      </sprite>
      <pointLight position={[0, 1.37, 0]} distance={4} intensity={5} color="#ff9b37" />
    </group>
    <group position={[1.8, 0, -0.4]} rotation-y={-0.4}>
      <RoundedBox args={[2.12, 0.38, 0.87]} position={[0, 0.34, 0]} radius={0.1}>
        <meshStandardMaterial color="#375450" />
      </RoundedBox>
      <RoundedBox args={[2.15, 0.82, 0.25]} position={[0, 0.69, -0.38]} rotation-x={-0.12} radius={0.12}>
        <meshStandardMaterial color="#3d6661" />
      </RoundedBox>
      {[-1, 1].map(side => <group key={side}>
        <RoundedBox args={[0.23, 0.48, 0.89]} position={[side, 0.52, 0]} radius={0.1}>
          <meshStandardMaterial color="#355855" />
        </RoundedBox>
        {[-0.32, 0.32].map(z => <mesh key={z} position={[side * 0.94, 0.11, z]}>
          <cylinderGeometry args={[0.05, 0.03, 0.22, 10]} />
          <meshStandardMaterial color="#41271d" />
        </mesh>)}
      </group>)}
    </group>
  </>;
}

export function StageInteriors({config, stage, eventSlug}: { config: VenueConfig; stage: StageSpec; eventSlug?: string }) {
  const theatre = config.type === "theatre";
  const lining = useSurface(theatre ? theatreWall : acousticWood);
  const { half_width: w, half_depth: d, roof_height: h } = config.enclosure;
  const [cx, cy, cz] = stage.center;
  return <>
    {[-1, 1].map(side => <mesh key={side} rotation-y={-side * Math.PI / 2} position={[side * (w - 0.39), h / 2, 0]}>
      <planeGeometry args={[d * 2 - 0.5, h]} />
      <meshBasicMaterial map={lining} toneMapped={false} />
    </mesh>)}
    <mesh position={[0, h / 2, -d + 0.34]}>
      <planeGeometry args={[w * 2 - 0.5, h]} />
      <meshBasicMaterial map={lining} toneMapped={false} />
    </mesh>
    {theatre && <group position={[cx, 0, cz - stage.depth * 0.44]}>
      <Curtains opening={stage.width * 0.76} span={Math.min(stage.width * 1.63, w * 1.95)} height={h} />
      <mesh position={[0, h * 0.54, -0.18]}>
        <planeGeometry args={[stage.width, h]} />
        <meshStandardMaterial color="#24162a" />
      </mesh>
      {[0.74, 0.78].map(f => <mesh key={f} position={[0, h * f, 0.55]}>
        <boxGeometry args={[stage.width * 1.5, 0.09, 0.14]} />
        <meshBasicMaterial color="#d39450" toneMapped={false} />
      </mesh>)}
    </group>}
    <group position={[cx, cy + stage.height + 0.05, cz]}>
      {eventSlug === "the-glass-menagerie" && <TheatreSet />}
      {eventSlug === "designing-the-invisible-lecture" && <LectureStage />}
    </group>
  </>;
}
