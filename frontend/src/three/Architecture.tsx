import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { StageSpec, VenueConfig } from "../lib/types";
import { buildTerraceGeometry } from "../venue-engine/terrace";
import { Stadium } from "./Stadium";
import { BowlDetails, turf } from "./BowlDetails";
import { BowlLights, ShowLights } from "./ShowLights";
import { StageInteriors } from "./StageInteriors";
import { CinemaInteriors } from "./CinemaInteriors";
import type { SceneLighting } from "./lighting";
import { textile, useSurface } from "./surfaces";
import { ScreenPanel } from "./Screen";

const DEG = Math.PI / 180;

function floodlightPositions(config: VenueConfig): { x: number; z: number; yaw: number }[] {
  const e = config.enclosure;
  return [45, 135, 225, 315].map((deg) => {
    const angle = deg * DEG;
    const x = Math.sin(angle) * e.half_width * 0.98;
    const z = -Math.cos(angle) * e.half_depth * 0.98;
    return { x, z, yaw: Math.atan2(-x, -z) };
  });
}

function tubeMesh(points: THREE.Vector3[], radius: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const segments = Math.max(2, points.length * 2);
  return new THREE.TubeGeometry(curve, segments, radius, 6, false);
}

function buildTruss(stage: StageSpec, trussY: number): THREE.BufferGeometry {
  const [cx, cy, cz] = stage.center;

  const trussZ = cz + stage.depth * 0.08;
  const towerX = stage.width / 2 + 1.4;
  const frontZ = trussZ + 0.24;
  const backZ = trussZ - 0.24;
  const points: THREE.BufferGeometry[] = [];
  const add = (values: [number, number, number][], radius = 0.055) => {
    points.push(tubeMesh(values.map(([x, y, z]) => new THREE.Vector3(x, y, z)), radius));
  };

  for (const z of [frontZ, backZ]) {
    add([[cx - towerX, trussY - 1.6, z], [cx - towerX, trussY, z], [cx + towerX, trussY, z], [cx + towerX, trussY - 1.6, z]], 0.075);
    const bays = Math.max(4, Math.floor((towerX * 2) / 2.8));
    for (let bay = 0; bay <= bays; bay += 1) {
      const x = cx - towerX + (bay * towerX * 2) / bays;
      add([[x, trussY - 1.6, z], [x, trussY, z]], 0.045);
    }
    for (let bay = 0; bay < bays; bay += 1) {
      const x1 = cx - towerX + (bay * towerX * 2) / bays;
      const x2 = cx - towerX + ((bay + 1) * towerX * 2) / bays;
      add([[x1, trussY - 1.6, z], [x2, trussY, z]], 0.035);
      add([[x2, trussY - 1.6, z], [x1, trussY, z]], 0.035);
    }
  }
  for (const x of [cx - towerX, cx + towerX]) {
    add([[x, trussY - 1.6, backZ], [x, trussY, backZ], [x, trussY, frontZ], [x, trussY - 1.6, frontZ], [x, trussY - 1.6, backZ]], 0.07);
  }
  add([[cx - towerX, cy + 0.25, trussZ], [cx - towerX, (cy + trussY) / 2, trussZ], [cx - towerX, trussY, trussZ]], 0.12);
  add([[cx + towerX, cy + 0.25, trussZ], [cx + towerX, (cy + trussY) / 2, trussZ], [cx + towerX, trussY, trussZ]], 0.12);

  const combined = mergeGeometries(points, false);
  points.forEach((geometry) => geometry.dispose());
  if (combined) return combined;
  return tubeMesh([[cx - towerX, trussY, trussZ], [cx + towerX, trussY, trussZ]].map(([x, y, z]) => new THREE.Vector3(x, y, z)), 0.07);
}

function StageRig({ stage, castShadows, trussY }: { stage: StageSpec; castShadows: boolean; trussY: number }) {
  const geometry = useMemo(() => buildTruss(stage, trussY), [stage, trussY]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const trussZ = stage.center[2] + stage.depth * 0.08;
  const lampX = [-0.36, -0.18, 0, 0.18, 0.36].map((fraction) => stage.center[0] + stage.width * fraction);
  return (
    <group>
      <mesh geometry={geometry} castShadow={castShadows}>
        <meshStandardMaterial color="#1b2429" roughness={0.5} metalness={0.58} />
      </mesh>
      {lampX.map((x) => (
        <group key={x} position={[x, trussY - 0.85, trussZ]}>
          <mesh>
            <cylinderGeometry args={[0.22, 0.28, 0.55, 14]} />
            <meshStandardMaterial color="#0e1316" roughness={0.5} metalness={0.6} />
          </mesh>
          <mesh position={[0, -0.285, 0]} rotation-x={Math.PI / 2}>
            <circleGeometry args={[0.2, 16]} />
            <meshBasicMaterial color="#FFE3B8" toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function buildPlatform(stage: StageSpec): THREE.BufferGeometry {
  const halfWidth = stage.width / 2;
  const halfDepth = stage.depth / 2;
  const shape = new THREE.Shape();
  if (stage.shape === "round") {
    shape.absellipse(0, 0, halfWidth, halfWidth, 0, Math.PI * 2, false, 0);
  } else if (stage.shape === "thrust") {
    shape.moveTo(-halfWidth + 0.2, -halfDepth);
    shape.lineTo(halfWidth - 0.2, -halfDepth);
    shape.quadraticCurveTo(halfWidth, -halfDepth, halfWidth, -halfDepth + 0.2);
    shape.lineTo(halfWidth, halfDepth * 0.35);
    shape.lineTo(halfWidth * 0.3, halfDepth);
    shape.quadraticCurveTo(0, halfDepth + 1, -halfWidth * 0.3, halfDepth);
    shape.lineTo(-halfWidth, halfDepth * 0.35);
    shape.lineTo(-halfWidth, -halfDepth + 0.2);
    shape.quadraticCurveTo(-halfWidth, -halfDepth, -halfWidth + 0.2, -halfDepth);
  } else {
    const radius = Math.min(0.6, halfWidth * 0.1, halfDepth * 0.18);
    shape.moveTo(-halfWidth + radius, -halfDepth);
    shape.lineTo(halfWidth - radius, -halfDepth);
    shape.quadraticCurveTo(halfWidth, -halfDepth, halfWidth, -halfDepth + radius);
    shape.lineTo(halfWidth, halfDepth - radius);
    shape.quadraticCurveTo(halfWidth, halfDepth, halfWidth - radius, halfDepth);
    shape.lineTo(-halfWidth + radius, halfDepth);
    shape.quadraticCurveTo(-halfWidth, halfDepth, -halfWidth, halfDepth - radius);
    shape.lineTo(-halfWidth, -halfDepth + radius);
    shape.quadraticCurveTo(-halfWidth, -halfDepth, -halfWidth + radius, -halfDepth);
  }
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(stage.height, 0.08),
    steps: 1,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.055,
    bevelThickness: 0.045,
    curveSegments: 10,
  });
  geometry.rotateX(Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function StagePlatform({ stage, castShadows }: { stage: StageSpec; castShadows: boolean }) {
  const geometry = useMemo(() => buildPlatform(stage), [stage]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const [cx, cy, cz] = stage.center;
  return (
    <mesh geometry={geometry} position={[cx, cy + Math.max(stage.height, 0.08), cz]} castShadow={castShadows} receiveShadow>
      <meshStandardMaterial color="#1c2428" roughness={0.76} metalness={0.11} />
    </mesh>
  );
}

function StageTrim({ stage }: { stage: StageSpec }) {
  const [cx, cy, cz] = stage.center;
  const curve = useMemo(
    () => new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx - stage.width * 0.43, cy + Math.max(0.1, stage.height - 0.11), cz + stage.depth * 0.49),
      new THREE.Vector3(cx, cy + Math.max(0.1, stage.height - 0.11), cz + stage.depth * 0.49 + (stage.shape === "thrust" ? 0.8 : 0)),
      new THREE.Vector3(cx + stage.width * 0.43, cy + Math.max(0.1, stage.height - 0.11), cz + stage.depth * 0.49),
    ]),
    [cx, cy, cz, stage.depth, stage.height, stage.shape, stage.width],
  );
  return (
    <mesh>
      <tubeGeometry args={[curve, 32, 0.035, 8, false]} />
      <meshBasicMaterial color="#e9a13b" toneMapped={false} />
    </mesh>
  );
}

export function Architecture({
  config,
  castShadows = true,
  lighting = "screening",
  eventSlug,
  trailerId,
  trailerOpen = false,
  trailerMuted = false,
  technicalView = false,
  cinemaFormat = "standard",
}: {
  eventSlug?: string;
  config: VenueConfig;
  castShadows?: boolean;
  lighting?: SceneLighting;
  trailerId?: string | null;
  trailerOpen?: boolean;
  trailerMuted?: boolean;
  technicalView?: boolean;
  cinemaFormat?: string;
}) {
  const enclosure = config.enclosure;
  const oval = enclosure.shape !== "rect";
  const surface = useSurface(config.field ? turf : textile);
  const cinema = config.type === "cinema";
  const stadium = oval && !enclosure.roof && config.type === "stadium";
  const shell = enclosure.shell_color || "#162026";
  const terrace = useMemo(() => buildTerraceGeometry(config), [config]);

  useEffect(() => () => terrace?.dispose(), [terrace]);

  const roofBeams = useMemo(() => {
    if (!enclosure.roof) return [] as { z: number; chord: number }[];
    const beams: { z: number; chord: number }[] = [];
    if (oval) {
      const step = Math.max(5, enclosure.half_depth / 7);
      for (let z = -enclosure.half_depth * 0.78; z <= enclosure.half_depth * 0.78; z += step) {
        const halfChord = enclosure.half_width * Math.sqrt(Math.max(0, 1 - (z / enclosure.half_depth) ** 2)) * 0.96;
        if (halfChord > 4) beams.push({ z, chord: halfChord * 2 });
      }
    } else {
      const step = Math.max(4, enclosure.half_depth / 4);
      for (let z = -enclosure.half_depth * 0.58; z <= enclosure.half_depth * 0.58; z += step) {
        beams.push({ z, chord: enclosure.half_width * 1.94 });
      }
    }
    return beams;
  }, [enclosure, oval]);

  const pilasterPositions = useMemo(() => {
    if (oval) return [] as number[];
    const count = Math.max(2, Math.floor((enclosure.half_depth * 2) / 3.4));
    const list: number[] = [];
    for (let i = 0; i < count; i += 1) {
      list.push(-enclosure.half_depth + ((i + 0.5) * (enclosure.half_depth * 2)) / count);
    }
    return list;
  }, [enclosure, oval]);

  const mast = useMemo(() => (oval ? floodlightPositions(config) : []), [config, oval]);

  const { stage, field } = config;
  const trussY = stage ? Math.min(enclosure.roof ? enclosure.roof_height - 0.65 : Infinity, Math.max(stage.center[1] + stage.height + 11,
    ...config.screens.map(screen => screen.center[1] + screen.height / 2 + 2.8))) : 0;

  return (
    <group>
      {/* ------------------------------------------------ floor */}
      {oval ? (
        <mesh rotation-x={-Math.PI / 2} position={[0, -0.05, 0]} scale={[enclosure.half_width, enclosure.half_depth, 1]} receiveShadow>
          <circleGeometry args={[1, 96]} />
          <meshStandardMaterial color={stadium ? "#425b32" : "#0c1317"} roughness={0.96} metalness={0.02} />
        </mesh>
      ) : (
        <mesh position={[0, -0.05, 0]} receiveShadow>
          <boxGeometry args={[enclosure.half_width * 2 + 0.6, 0.1, enclosure.half_depth * 2 + 0.6]} />
          <meshStandardMaterial
            map={cinema ? surface : null}
            color={cinema ? "#3a232e" : config.type === "theatre" ? "#39202c" : "#0f171b"}
            roughness={cinema ? 0.96 : 0.92}
            metalness={0.03}
          />
        </mesh>
      )}

      {/* ------------------------------------------------ walls */}
      {stadium ? <Stadium enclosure={enclosure} /> : oval ? (
        <>
          <mesh position={[0, enclosure.wall_height / 2, 0]} scale={[enclosure.half_width, 1, enclosure.half_depth]}>
            <cylinderGeometry args={[1, 1, enclosure.wall_height, 96, 1, true]} />
            <meshStandardMaterial color={shell} roughness={0.88} metalness={0.08} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, enclosure.wall_height, 0]} rotation-x={Math.PI / 2} scale={[enclosure.half_width, enclosure.half_depth, 1]}>
            <torusGeometry args={[1, 0.012, 6, 96]} />
            <meshStandardMaterial color="#3a4a52" roughness={0.65} metalness={0.35} />
          </mesh>
        </>
      ) : (
        <group>
          {[-1, 1].map((side) => (
            <group key={side}>
              {config.type === "cinema" && side === 1 ? (
                <>
                  {[-1, 1].map((doorSide) => (
                    <mesh key={doorSide} position={[doorSide * (enclosure.half_width + 1.6) / 2, enclosure.wall_height / 2, side * enclosure.half_depth]}>
                      <boxGeometry args={[(enclosure.half_width * 2 - 3.2) / 2, enclosure.wall_height, 0.5]} />
                      <meshStandardMaterial color={shell} roughness={0.9} metalness={0.04} />
                    </mesh>
                  ))}
                  <mesh position={[0, (enclosure.wall_height + 2.8) / 2, side * enclosure.half_depth]}>
                    <boxGeometry args={[3.2, enclosure.wall_height - 2.8, 0.5]} />
                    <meshStandardMaterial color={shell} roughness={0.9} metalness={0.04} />
                  </mesh>
                </>
              ) : (
                <mesh position={[0, enclosure.wall_height / 2, side * enclosure.half_depth]}>
                  <boxGeometry args={[enclosure.half_width * 2 + 0.6, enclosure.wall_height, 0.5]} />
                  <meshStandardMaterial color={shell} roughness={0.9} metalness={0.04} />
                </mesh>
              )}
              <mesh position={[side * enclosure.half_width, enclosure.wall_height / 2, 0]}>
                <boxGeometry args={[0.5, enclosure.wall_height, enclosure.half_depth * 2 + 0.6]} />
                <meshStandardMaterial color={shell} roughness={0.9} metalness={0.04} />
              </mesh>
              {/* wainscot + pilasters for architectural rhythm */}
              <mesh position={[side * (enclosure.half_width - 0.2), 0.55, 0]}>
                <boxGeometry args={[0.12, 1.1, enclosure.half_depth * 2 - 1.2]} />
                <meshStandardMaterial color="#131c21" roughness={0.85} />
              </mesh>
              {!cinema && pilasterPositions.map((z) => (
                <mesh key={z} position={[side * (enclosure.half_width - 0.22), enclosure.wall_height * 0.46, z]}>
                  <boxGeometry args={[0.3, enclosure.wall_height * 0.92, 0.16]} />
                  <meshStandardMaterial color="#222e35" roughness={0.82} metalness={0.08} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}

      {/* ------------------------------------------------ roof / trusses / floodlights */}
      {enclosure.roof && (
        <>
          {oval ? (
            <mesh rotation-x={Math.PI / 2} position={[0, enclosure.roof_height, 0]} scale={[enclosure.half_width * 1.004, enclosure.half_depth * 1.004, 1]}>
              <circleGeometry args={[1, 64]} />
              <meshStandardMaterial color="#080d10" roughness={1} side={THREE.DoubleSide} />
            </mesh>
          ) : (
            <mesh position={[0, enclosure.roof_height + 0.15, 0]}>
              <boxGeometry args={[enclosure.half_width * 2 + 0.6, 0.3, enclosure.half_depth * 2 + 0.6]} />
              <meshStandardMaterial color="#080d10" roughness={1} />
            </mesh>
          )}
          {!cinema && roofBeams.map((beam) => (
            <mesh key={beam.z} position={[0, enclosure.roof_height - 1.05, beam.z]}>
              <boxGeometry args={[beam.chord, 0.3, 0.3]} />
              <meshStandardMaterial color="#1e292f" roughness={0.5} metalness={0.55} />
            </mesh>
          ))}
        </>
      )}
      {!enclosure.roof &&
        oval &&
        mast.map((item) => (
          <group key={`${item.x}-${item.z}`} position={[item.x, 0, item.z]} rotation-y={item.yaw}>
            <mesh position={[0, (enclosure.wall_height + 17) / 2, 0]}>
              <cylinderGeometry args={[0.34, 0.68, enclosure.wall_height + 17, 12]} />
              <meshStandardMaterial color="#1c262c" roughness={0.6} metalness={0.5} />
            </mesh>
            <mesh position={[0, enclosure.wall_height + 17, 0]}>
              <boxGeometry args={[7.5, 3.4, 0.7]} />
              <meshStandardMaterial color="#141c20" roughness={0.5} metalness={0.5} />
            </mesh>
            <mesh position={[0, enclosure.wall_height + 17, 0.41]}>
              <planeGeometry args={[6.9, 2.8]} />
              <meshBasicMaterial color="#FFF1D4" toneMapped={false} />
            </mesh>
          </group>
        ))}

      {(oval || config.type === "theatre") && <BowlDetails config={config} />}
      {/* ------------------------------------------------ tiered decks */}
      {terrace && (
        <mesh geometry={terrace} receiveShadow={castShadows}>
          <meshStandardMaterial map={cinema ? surface : null} color={cinema ? "#4d3440" : "#25313a"} roughness={0.93} metalness={0.04} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* ------------------------------------------------ field */}
      {field &&
        (() => {
          const [fx, fz] = field.center;
          if (field.shape === "rect") {
            const hw = field.half_width;
            const hd = field.half_depth;
            return (
              <group position={[fx, 0.02, fz]}>
                <mesh rotation-x={-Math.PI / 2} receiveShadow>
                  <planeGeometry args={[hw * 2, hd * 2]} />
                  <meshStandardMaterial map={surface} roughness={0.95} />
                </mesh>
                {[
                  [0, hd - 0.12, hw * 2, 0.24],
                  [0, -hd + 0.12, hw * 2, 0.24],
                  [-hw + 0.12, 0, 0.24, hd * 2],
                  [hw - 0.12, 0, 0.24, hd * 2],
                  [0, 0, 0.2, hd * 2],
                ].map(([x, z, w, d], index) => (
                  <mesh key={index} position={[x, 0.02, z]} rotation-x={-Math.PI / 2}>
                    <planeGeometry args={[w, d]} />
                    <meshBasicMaterial color="#d3e2d5" transparent opacity={index === 4 ? 0.4 : 0.6} />
                  </mesh>
                ))}
              </group>
            );
          }
          const rx = field.shape === "circle" ? field.radius : field.radius_x;
          const rz = field.shape === "circle" ? field.radius : field.radius_z;
          return (
            <group position={[fx, 0.02, fz]}>
              <mesh rotation-x={-Math.PI / 2} scale={[rx, rz, 1]} receiveShadow>
                <circleGeometry args={[1, 72]} />
                <meshStandardMaterial map={surface} roughness={0.95} />
              </mesh>
              <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]} scale={[rx * 0.94, rz * 0.94, 1]}>
                <ringGeometry args={[0.988, 1, 72]} />
                <meshBasicMaterial color="#d3e2d5" transparent opacity={0.55} />
              </mesh>
              <mesh rotation-x={-Math.PI / 2} position={[0, 0.015, 0]} scale={[rx * 0.56, rz * 0.56, 1]}>
                <ringGeometry args={[0.975, 1, 64]} />
                <meshBasicMaterial color="#a9c6ae" transparent opacity={0.32} />
              </mesh>
              {field.surface === "turf" && (
                <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
                  <planeGeometry args={[3.0, 20]} />
                  <meshStandardMaterial color="#b9a57c" roughness={0.9} />
                </mesh>
              )}
            </group>
          );
        })()}

      {/* ------------------------------------------------ stage */}
      {stage && (
        <group>
          <StagePlatform stage={stage} castShadows={castShadows} />
          {config.type === "arena" && [-0.41, -0.29, -0.15, 0.15, 0.29, 0.41].map(fraction =>
            <group key={fraction} position={[stage.center[0] + stage.width * fraction, stage.center[1] + stage.height + 0.37, stage.center[2] + stage.depth * 0.427]}>
              <mesh rotation-x={0.46}>
                <boxGeometry args={[1.15, 0.54, 0.65]} />
                <meshStandardMaterial color="#14121e" roughness={0.66} />
              </mesh>
              <mesh position={[0, -0.14, 0.38]}>
                <planeGeometry args={[0.81, 0.034]} />
                <meshBasicMaterial color="#ffbc7f" toneMapped={false} />
              </mesh>
            </group>
          )}
          <StageTrim stage={stage} />
          {stage.led_backdrop !== false && config.screens.length === 0 && (
            <ScreenPanel
              screen={{
                id: "stage-backdrop",
                label: "Stage backdrop",
                kind: "led",
                center: [stage.center[0], stage.center[1] + stage.height + 5, stage.center[2] - stage.depth / 2 + 0.4],
                width: stage.width * 0.7,
                height: 8,
                normal: [0, 0, 1],
              }}
              lighting={lighting}
            />
          )}
          <StageRig stage={stage} castShadows={castShadows} trussY={trussY} />
          {config.type === "arena" && <>
            <ShowLights stage={stage} height={trussY} />
            <BowlLights config={config} />
          </>}
          {(config.type === "theatre" || config.type === "auditorium") &&
            <StageInteriors config={config} stage={stage} eventSlug={eventSlug} />}
        </group>
      )}

      {/* ------------------------------------------------ screens */}
      {config.screens.map((screen, index) => (
        <ScreenPanel
          key={screen.id}
          screen={screen}
          lighting={lighting}
          projection={config.type === "cinema" && index === 0 && !technicalView ? "/house-reel.webp" : eventSlug === "aurora-afterglow-world-tour" && screen.id === "main-led" ? "/programme.png" : undefined}
          titleCard={eventSlug === "designing-the-invisible-lecture" ? "lecture" : eventSlug === "meridian-test-day-three" ? "cricket" : undefined}
          trailerId={index === 0 ? trailerId : undefined}
          trailerOpen={trailerOpen}
          trailerMuted={trailerMuted}
          technicalView={technicalView && index === 0}
        />
      ))}

      {config.type === "cinema" && (
        <CinemaInteriors
          config={config}
          lighting={lighting}
          technicalView={technicalView}
          cinemaFormat={cinemaFormat}
        />
      )}

      {/* ------------------------------------------------ sightline obstructions (visible, so the preview is honest) */}
      {config.obstructions
        .filter((item) => item.kind !== "roof_truss")
        .map((item) => {
          const size: [number, number, number] = [item.max[0] - item.min[0], item.max[1] - item.min[1], item.max[2] - item.min[2]];
          const center: [number, number, number] = [
            (item.max[0] + item.min[0]) / 2,
            (item.max[1] + item.min[1]) / 2,
            (item.max[2] + item.min[2]) / 2,
          ];
          const overhang = item.kind === "balcony_overhang";
          if (item.kind === "pillar" && config.type === "theatre") {
            return <group key={item.id} position={center}>
              <mesh castShadow={castShadows}>
                <boxGeometry args={size} />
                <meshStandardMaterial color="#4a2c2b" />
              </mesh>
              {[-0.46, -0.42, 0.39, 0.45].map(y => <mesh key={y} position={[0, y * size[1], 0]}>
                <boxGeometry args={[size[0] + 0.016, 0.07, size[2] + 0.016]} />
                <meshStandardMaterial color="#cc8a42" metalness={0.33} roughness={0.5} />
              </mesh>)}
              <mesh position={[0, size[1] / 2 - 0.23, size[2] / 2 + 0.009]}>
                <planeGeometry args={[size[0] * 0.68, 0.08]} />
                <meshBasicMaterial color="#ffce79" toneMapped={false} />
              </mesh>
            </group>;
          }
          return (
            <mesh key={item.id} position={center} castShadow={castShadows && !overhang}>
              <boxGeometry args={size} />
              <meshStandardMaterial
                color={item.kind === "pillar" ? "#2c363c" : "#141c20"}
                roughness={0.78}
                metalness={0.16}
              />
            </mesh>
          );
        })}
    </group>
  );
}
