import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { EnclosureSpec } from "../lib/types";
import { paintedSurface, softLight, useSurface } from "./surfaces";

const TAU = Math.PI * 2;

function glazing() {
  const map = paintedSurface(768, 512, ctx => {
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, "#334451");
    sky.addColorStop(0.26, "#6d92a1");
    sky.addColorStop(0.49, "#31465c");
    sky.addColorStop(0.73, "#172334");
    sky.addColorStop(1, "#26313a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 768, 512);
    for (let y = 0; y < 512; y += 128) {
      for (let x = 0; x < 768; x += 32) {
        const shine = Math.sin(x * 13.89 + y * 7.1);
        ctx.fillStyle = shine > 0.76 ? "#ffa85066" : shine > 0 ? "#c3edfe28" : "#05101933";
        ctx.fillRect(x, y, 30, 126);
        ctx.fillStyle = "#17202b";
        ctx.fillRect(x, y, 2, 128);
        ctx.fillRect(x, y + 44, 32, 2);
        ctx.fillStyle = "#f6ddb6";
        ctx.fillRect(x + 4, y + 28, 24, 2);
      }
      ctx.fillStyle = "#182635";
      ctx.fillRect(0, y, 768, 24);
      ctx.fillStyle = "#8f9b9f";
      ctx.fillRect(0, y, 768, 6);
    }
  });
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = 18;
  return map;
}

function park() {
  // One unit in the texture is 1/256 of the outer wall radius.
  return paintedSurface(2048, 2048, ctx => {
    ctx.translate(1024, 1024);
    const ring = (r: number, width: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
    };
    ctx.fillStyle = "#566b45";
    ctx.fillRect(-1024, -1024, 2048, 2048);
    for (let i = 0; i < 24; i++) {
      ctx.rotate(TAU / 24);
      ctx.fillStyle = i % 3 ? "#949886" : "#b6b2a5";
      ctx.fillRect(-10, 256, 20, 1100);
    }
    ring(352, 28, "#b6b4a4");
    ring(352, 21, "#45494b");
    ctx.setLineDash([8, 7]);
    ring(352, 1, "#ddd7b9");
    ctx.setLineDash([]);
    ring(278, 84, "#afaa9d");
    for (let i = 0; i < 13; i++) ring(261 + i * 4.6, 0.6, "#777770");
    for (let i = 0; i < 120; i++) {
      ctx.rotate(TAU / 120);
      ctx.fillStyle = "#83847a";
      ctx.fillRect(0, 255, 0.7, 65);
    }
    const shade = ctx.createRadialGradient(-10, -10, 246, -14, -14, 290);
    shade.addColorStop(0, "#101827be");
    shade.addColorStop(0.78, "#11192a67");
    shade.addColorStop(1, "#11192a00");
    ctx.fillStyle = shade;
    ctx.fillRect(-340, -340, 680, 680);
  });
}

// Orient all foliage cutouts in view space within a single instanced draw.
const faceCamera: THREE.MeshBasicMaterial["onBeforeCompile"] = shader => {
  shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
    mat4 mv = modelViewMatrix * instanceMatrix;
    vec4 mvPosition = mv[3];
    mvPosition.xy += transformed.xy * vec2(length(mv[0].xyz), length(mv[1].xyz));
    gl_Position = projectionMatrix * mvPosition;
  `);
};

function Trees() {
  const trees = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const foliage = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useThree(state => state.invalidate);
  const shade = useSurface(softLight);
  const count = 1200;
  useEffect(() => {
    const material = foliage.current;
    if (!material) return;
    let active = true;
    const leaves = new THREE.TextureLoader().load("/oak.png", texture => {
      if (!active) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      material.map = texture;
      material.needsUpdate = true;
      material.visible = true;
      if (shadows.current) shadows.current.visible = true;
      invalidate();
    });
    return () => { active = false; leaves.dispose(); };
  }, [invalidate]);
  useLayoutEffect(() => {
    if (!trees.current || !shadows.current) return;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    let seed = 97;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const angle = (i % 24 + 0.15 + random() * 0.7) * TAU / 24;
      const r = i < 144 ? 1.29 : 1.49 + random() ** 1.6 * 2.3;
      const size = i < 144 ? 0.071 : 0.09 + random() * 0.104;
      const x = Math.sin(angle) * r, z = Math.cos(angle) * r;
      const height = size * (0.82 + random() * 0.36);
      transform.position.set(x, height * 0.395, z);
      transform.scale.set(size, height, size);
      transform.rotation.set(0, 0, 0);
      transform.updateMatrix();
      trees.current.setMatrixAt(i, transform.matrix);
      trees.current.setColorAt(i, color.setRGB(0.58 + random() * 0.3, 0.78 + random() * 0.2, 0.9 + random() * 0.46));
      transform.position.set(x - size * 0.22, 0.001, z - size * 0.19);
      transform.rotation.x = -Math.PI / 2;
      transform.scale.set(size * 1.65, size * 1.38, 1);
      transform.updateMatrix();
      shadows.current.setMatrixAt(i, transform.matrix);
    }
    if (trees.current.instanceColor) trees.current.instanceColor.needsUpdate = true;
    for (const mesh of [trees.current, shadows.current]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, []);
  return <>
    <instancedMesh ref={trees} args={[undefined, undefined, count]} raycast={() => null}>
      <planeGeometry />
      <meshBasicMaterial ref={foliage} visible={false} onBeforeCompile={faceCamera} alphaTest={0.38} toneMapped={false} />
    </instancedMesh>
    <instancedMesh ref={shadows} visible={false} args={[undefined, undefined, count]} raycast={() => null}>
      <planeGeometry />
      <meshBasicMaterial transparent color="#0a1420" opacity={0.84} map={shade} depthWrite={false} />
    </instancedMesh>
  </>;
}

function shellStructure(w: number, h: number, d: number) {
  const ribs: THREE.BufferGeometry[] = [];
  const bays = 96;
  const point = (theta: number, radius: number, y: number) =>
    new THREE.Vector3(w * radius * Math.sin(theta), y, d * radius * Math.cos(theta));
  const up = new THREE.Vector3(0, 1, 0);
  const brace = (a: THREE.Vector3, b: THREE.Vector3, thickness: number) => {
    const delta = b.clone().sub(a);
    const mid = a.clone().lerp(b, 0.5);
    const tube = new THREE.CylinderGeometry(thickness, thickness, delta.length(), 6, 1, true);
    tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, delta.normalize()));
    ribs.push(tube.translate(mid.x, mid.y, mid.z));
  };
  const roofY = (a: number, t: number) =>
    h * (1.045 + 0.063 * Math.cos(4 * a) + 0.033 * Math.cos(a * bays) + 0.075 * Math.sin(Math.PI * t));
  const roof = new THREE.PlaneGeometry(1, 1, bays * 6, 10);
  const positions = roof.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const angle = (positions.getX(i) + 0.5) * TAU;
    const t = 0.5 - positions.getY(i);
    const p = point(angle, 0.858 + 0.195 * t, roofY(angle, t));
    positions.setXYZ(i, p.x, p.y, p.z);
  }
  roof.computeVertexNormals();
  for (let i = 0; i < bays; i++) {
    const angle = TAU * i / bays;
    const base = point(angle, 1.014, 0);
    const high = point(angle, 1.045, roofY(angle, 1));
    brace(base, high, 0.25);
    brace(base, point(angle + (i % 2 ? -1 : 1) * TAU / bays, 1.043, h), 0.16);
    brace(high, point(angle, 0.858, roofY(angle, 0)), 0.12);
    brace(point(angle, 1.023, h * 0.7), point(angle, 0.858, roofY(angle, 0)), 0.12);
  }
  const truss = mergeGeometries(ribs);
  ribs.forEach(g => g.dispose());
  return { roof, truss };
}

export function Stadium({ enclosure }: { enclosure: EnclosureSpec }) {
  const {half_width: w, half_depth: d, wall_height: h} = enclosure;
  const map = useSurface(glazing);
  const plaza = useSurface(park);
  const { roof, truss } = useMemo(() => shellStructure(w, h, d), [w, h, d]);
  useEffect(() => () => { roof.dispose(); truss.dispose(); }, [roof, truss]);
  return <>
    <mesh geometry={roof}>
      <meshStandardMaterial color="#e4e5df" side={THREE.DoubleSide} roughness={0.62} />
    </mesh>
    <mesh geometry={truss}>
      <meshStandardMaterial color="#c3ced6" roughness={0.4} metalness={0.26} />
    </mesh>
    <mesh position={[0, h * 0.5, 0]} scale={[w, 1, d]}>
      <cylinderGeometry args={[1, 1, h, 192, 1, true]} />
      <meshStandardMaterial map={map} side={THREE.DoubleSide} roughness={0.34} metalness={0.18} />
    </mesh>
    {[0.29, 0.56, 0.84].map(fraction =>
      <mesh key={fraction} position={[0, h * fraction, 0]} scale={[w, 1, d]}>
        <cylinderGeometry args={[1.014, 1.014, 0.48, 192, 1, true]} />
        <meshStandardMaterial color="#dce5e5" />
      </mesh>
    )}
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.15, 0]}>
      <circleGeometry args={[Math.max(w, d) * 7, 64]} />
      <meshStandardMaterial color="#566b45" />
    </mesh>
    <group scale={[w, Math.min(w, d), d]} position={[0, -0.12, 0]}>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[8, 8]} />
        <meshStandardMaterial roughness={1} map={plaza} />
      </mesh>
      <Trees />
    </group>
  </>;
}
