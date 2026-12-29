import { useMemo, useEffect } from "react";
import * as THREE from "three";
import type { StageSpec, VenueConfig } from "../lib/types";
import { useSurface, softLight } from "./surfaces";

// A translucent tapered beam with soft edges on the silhouette, viewed from any bank.
const beamVertex = `
  varying float fade;
  varying vec3 vNormalView;
  varying vec3 vEye;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    fade = uv.y;
    vNormalView = normalMatrix * normal;
    vEye = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;
const beamFragment = `
  varying float fade;
  varying vec3 vNormalView;
  varying vec3 vEye;
  uniform vec3 tint;
  void main() {
    float edge = max(0., dot(normalize(vNormalView), normalize(vEye)));
    gl_FragColor = vec4(tint, 0.42 * edge * edge * pow(fade, 1.45));
  }
`;

export function ShowLights({stage, height}: {stage: StageSpec; height: number}) {
  const glow = useSurface(softLight);
  const [cx, cy, cz] = stage.center;
  const width = stage.width;
  const top = cy + stage.height;
  const rigZ = cz + stage.depth * 0.08;
  const beams = useMemo(() => Array.from({length: 15}, (_, i) => {
    const x = (i - 7) * width / 16;
    const source = new THREE.Vector3(cx + x, height - 1.5, rigZ);
    const target = new THREE.Vector3(cx + x * (i % 2 ? -0.48 : 1.24), top, rigZ + (i % 2 ? 4 : 14));
    const vector = source.clone().sub(target);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vector.clone().normalize());
    const tint = new THREE.Color(i % 2 ? "#ff9744" : "#b78cff");
    return {source, rotation, uniforms: { tint: { value: tint } }, length: vector.length(), middle: source.clone().lerp(target, 0.5)};
  }), [width, cx, rigZ, top, height]);
  return <>
    {beams.map(({source, rotation, length, middle, uniforms}, i) => <group key={i}>
      <mesh position={middle} quaternion={rotation}>
        <cylinderGeometry args={[0.13, length * 0.13, length, 24, 1, true]} />
        <shaderMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending}
          uniforms={uniforms} vertexShader={beamVertex} fragmentShader={beamFragment} />
      </mesh>
      <sprite position={source} scale={[6, 6, 1]}>
        <spriteMaterial map={glow} depthWrite={false} blending={THREE.AdditiveBlending} color={uniforms.tint.value} />
      </sprite>
      <mesh position={source}><sphereGeometry args={[0.18, 8, 6]} /><meshBasicMaterial color="#fff5de" toneMapped={false} /></mesh>
    </group>)}
    {[-1, 1].map(side => <pointLight key={side} position={[cx + side * width * 0.42, top + 3.2, cz + 1]} color="#983eff" distance={20} intensity={370} />)}
  </>;
}

export function BowlLights({config}: {config: VenueConfig}) {
  const {half_width: rx, half_depth: rz, wall_height: height} = config.enclosure;
  const map = useSurface(softLight);
  const ring = useMemo(() => {
    const pos = [];
    for (let i = 0; i < 72; i++) {
      const t = Math.PI * 2 * i / 72;
      for (let j = 0; j < 5; j++) {
        const a = t + j * 0.007;
        pos.push(Math.sin(a) * (rx - 2), height - 1, Math.cos(a) * (rz - 2));
      }
    }
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  }, [height, rx, rz]);
  useEffect(() => () => ring.dispose(), [ring]);
  return <>
    {[0, 0.38].map(dy => <mesh key={dy} position={[0, height - 2 + dy, 0]} scale={[rx - 1, 1, rz - 1]}>
      <cylinderGeometry args={[1, 1, 0.09, 160, 1, true]} />
      <meshBasicMaterial color={dy ? "#8352bf" : "#ea8858"} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>)}
    <points geometry={ring}>
      <pointsMaterial size={1.6} map={map} color="#fff3da" transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  </>;
}
