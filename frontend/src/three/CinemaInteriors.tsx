import { RoundedBox } from "@react-three/drei";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { ScreenSpec, Vec3, VenueConfig } from "../lib/types";
import { cinemaAcousticLayout, type AcousticFixture, type CinemaFormat } from "../venue-engine/cinemaFormats";
import { cinemaAxis } from "../venue-engine/camera";
import { activeSections } from "../venue-engine/terrace";
import { AisleSteps, Curtains, WallLining } from "./HouseDetails";
import type { SceneLighting } from "./lighting";
import { textile, useSurface } from "./surfaces";

interface CinemaInteriorsProps {
  config: VenueConfig;
  lighting: SceneLighting;
  technicalView?: boolean;
  cinemaFormat?: string;
}

type Position = [number, number, number];

function worldPoint(screen: ScreenSpec, x: number, y: number, depth: number): Position {
  const nx = screen.normal[0];
  const nz = screen.normal[2];
  const length = Math.hypot(nx, nz) || 1;
  const forwardX = nx / length;
  const forwardZ = nz / length;
  return [screen.center[0] + (nz / length) * x + forwardX * depth, y, screen.center[2] - (nx / length) * x + forwardZ * depth];
}

function boxAt(
  screen: ScreenSpec,
  x: number,
  y: number,
  depth: number,
  size: Position,
  color: string,
  options: { emissive?: string; intensity?: number; metalness?: number } = {},
  key?: string,
) {
  const nx = screen.normal[0];
  const nz = screen.normal[2];
  const rotation = Math.atan2(nx, nz);
  return (
    <mesh key={key} position={worldPoint(screen, x, y, depth)} rotation-y={rotation}>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color={color}
        roughness={options.metalness ? 0.48 : 0.86}
        metalness={options.metalness ?? 0.04}
        emissive={options.emissive ?? "#000000"}
        emissiveIntensity={options.intensity ?? 0}
        toneMapped={options.intensity === undefined}
      />
    </mesh>
  );
}

function Speaker({
  position,
  aim,
  scale = 1,
  technical = false,
  role,
}: {
  position: Vec3;
  aim: Vec3;
  scale?: number;
  technical?: boolean;
  role: AcousticFixture["role"];
}) {
  const quat = useMemo(() => {
    const from = new THREE.Vector3(position[0], position[1], position[2]);
    const to = new THREE.Vector3(aim[0], aim[1], aim[2]);
    const dir = to.sub(from).normalize();
    if (dir.lengthSq() < 1e-6) return new THREE.Quaternion();
    // Standard enclosure points local +Z toward target.
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  }, [position, aim]);

  const isSub = role === "subwoofer";
  const isOverhead = role === "overhead_atmos";
  const coneColor = isSub ? "#f59e0b" : isOverhead ? "#38bdf8" : "#60a5fa";

  return (
    <group position={position} quaternion={quat}>
      <RoundedBox args={[0.56 * scale, (isSub ? 0.72 : 0.82) * scale, 0.38 * scale]} radius={0.05}>
        <meshStandardMaterial color={isSub ? "#0b0e12" : "#0e1318"} roughness={0.78} metalness={0.18} />
      </RoundedBox>
      <mesh position={[0, 0, 0.2 * scale]}>
        <circleGeometry args={[0.21 * scale, 20]} />
        <meshStandardMaterial color="#1b2327" roughness={0.91} />
      </mesh>
      <mesh position={[0, 0, 0.215 * scale]}>
        <circleGeometry args={[0.075 * scale, 16]} />
        <meshStandardMaterial color="#090b0d" roughness={0.9} />
      </mesh>
      {technical &&
        (isSub ? (
          <group position={[0, -0.18 * scale, 0.28 * scale]} rotation-x={-Math.PI / 2}>
            {[0.65, 1.15, 1.65].map((radius, idx) => (
              <mesh key={radius}>
                <ringGeometry args={[radius, radius + 0.05, 32]} />
                <meshBasicMaterial color={coneColor} transparent opacity={0.32 - idx * 0.08} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
              </mesh>
            ))}
          </group>
        ) : (
          <mesh position={[0, 0, 1.4]} rotation-x={-Math.PI / 2}>
            <coneGeometry args={[0.85, 2.4, 18, 1, true]} />
            <meshBasicMaterial color={coneColor} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
    </group>
  );
}

function worldYaw(screen: ScreenSpec): number {
  return Math.atan2(screen.normal[0], screen.normal[2]);
}

export function CinemaInteriors({
  config,
  lighting,
  technicalView = false,
  cinemaFormat = "standard",
}: CinemaInteriorsProps) {
  const axis = cinemaAxis(config);
  const carpetMap = useSurface(textile);
  const format = cinemaFormat as CinemaFormat;
  const atmosActive =
    format === "dolby" || format === "imax" || format === "plf" || format === "screenx" || format === "4dx" || technicalView;
  const fxActive = format === "4dx";
  const fixtures = useMemo(() => cinemaAcousticLayout(config, atmosActive), [config, atmosActive]);

  const projectorFrustum = useMemo(() => {
    if (!axis || !technicalView) return null;
    const { screen: scr, depth: roomD } = axis;
    const rHeight = config.enclosure.roof_height;
    const bY = Math.min(rHeight - 1.2, Math.max(6.2, rHeight * 0.64));
    const lensZ = roomD - 0.6;
    const lensHW = 0.22;
    const lensHH = 0.14;
    const scrZ = 0.04;
    const scrY = scr.center[1];
    const scrHW = scr.width * 0.485;
    const scrHH = scr.height * 0.485;

    const vertices = new Float32Array([
      -lensHW, bY + lensHH, lensZ,
       lensHW, bY + lensHH, lensZ,
       lensHW, bY - lensHH, lensZ,
      -lensHW, bY - lensHH, lensZ,
      -scrHW, scrY + scrHH, scrZ,
       scrHW, scrY + scrHH, scrZ,
       scrHW, scrY - scrHH, scrZ,
      -scrHW, scrY - scrHH, scrZ,
    ]);
    const indices = [
      0, 1, 5, 0, 5, 4,
      1, 2, 6, 1, 6, 5,
      2, 3, 7, 2, 7, 6,
      3, 0, 4, 3, 4, 7,
    ];
    const surface = new THREE.BufferGeometry();
    surface.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
    surface.setIndex(indices);
    surface.computeVertexNormals();
    const edges = new THREE.EdgesGeometry(surface, 15);
    return { surface, edges };
  }, [axis, config.enclosure.roof_height, technicalView]);

  useEffect(() => () => {
    projectorFrustum?.surface.dispose();
    projectorFrustum?.edges.dispose();
  }, [projectorFrustum]);

  const circulation = useMemo(() => {
    if (!axis) return { aisles: [], maxRowDepth: 0, ramps: [] };
    const scr = axis.screen;
    const wall = config.enclosure.half_width - 0.33;
    const banks = activeSections(config).flatMap(({ spec }) => {
      if (spec.layout.kind !== "straight" || spec.layout.angle !== 0) return [];
      const half =
        (spec.seats_per_row * (spec.seat_pitch ?? 0.56) + (spec.aisles_after?.length ?? 0) * (spec.aisle_width ?? 1.3)) / 2 + 0.12;
      return [{ spec, left: spec.layout.origin[0] - half, right: spec.layout.origin[0] + half, z: spec.layout.origin[1] }];
    }).sort((a, b) => a.left - b.left);

    const aisles: { xLeft: number; xRight: number; startDepth: number; endDepth: number; startY: number; endY: number }[] = [];
    const ramps: { x: number; width: number; startDepth: number; endDepth: number; topY: number }[] = [];
    let maxRowDepth = 0;

    for (let gap = 0; gap <= banks.length && banks.length; gap += 1) {
      const left = banks[gap - 1];
      const right = banks[gap];
      const a = left?.right ?? -wall;
      const b = right?.left ?? wall;
      if (b - a < 0.2 || b - a > 2.8) continue;
      const bank = !right || (left && left.spec.rows >= right.spec.rows) ? left : right;
      const rowDepth = bank.spec.row_depth ?? 0.92;
      const rowRise = bank.spec.row_rise ?? 0.36;
      const baseY = bank.spec.elevation ?? 0;
      const frontDepth = bank.z - scr.center[2] - 0.46;
      const endDepth = frontDepth + bank.spec.rows * rowDepth;
      const endY = baseY + Math.max(0, bank.spec.rows - 1) * rowRise;
      maxRowDepth = Math.max(maxRowDepth, endDepth);
      if (gap >= 1 && gap < banks.length) {
        aisles.push({ xLeft: a, xRight: b, startDepth: frontDepth, endDepth, startY: baseY, endY });
        if (baseY > 0.08) {
          const rampLen = Math.min(Math.max(1.8, baseY * 12), Math.max(1.8, frontDepth - 1.6));
          ramps.push({
            x: (a + b) / 2,
            width: Math.min(1.15, b - a - 0.06),
            startDepth: frontDepth - rampLen,
            endDepth: frontDepth,
            topY: baseY,
          });
        }
      }
    }
    return { aisles, maxRowDepth, ramps };
  }, [axis, config]);

  if (!axis) return null;
  const { screen, depth: roomDepth } = axis;
  const roomWidth = config.enclosure.half_width * 2;
  const screening = lighting === "screening";
  const emergency = lighting === "emergency";
  const yaw = worldYaw(screen);
  const rearWallDepth = roomDepth;
  const halfWidth = config.enclosure.half_width;
  const roof = config.enclosure.roof_height;

  const sideScreens = config.screens.filter((item) => item.id.startsWith("screenx-"));
  const hasSideWings = sideScreens.length > 0;
  const boothY = Math.min(roof - 1.2, Math.max(6.2, roof * 0.64));
  const baffleXs = [-0.58, -0.22, 0.22, 0.58].map((fraction) => Number((halfWidth * fraction).toFixed(2)));
  const atmosRailsX = [-0.34, 0.34].map((fraction) => Number((halfWidth * fraction).toFixed(2)));

  const maxSectionElevation = Math.max(
    0.4,
    ...config.levels.flatMap((lvl) =>
      lvl.sections.filter((s) => !s.disabled).map((s) => (s.elevation ?? 0) + (s.rows - 1) * (s.row_rise ?? 0.36)),
    ),
  );
  const rearExitY = Math.min(boothY - 2.2, Math.max(1.18, maxSectionElevation));
  const sideExitDepth = Math.max(5.5, rearWallDepth - 2.8);

  return (
    <group>
      <AisleSteps config={config} lighting={lighting} />
      <group position={worldPoint(screen, 0, 0, 0)} rotation-y={yaw}>
        <WallLining halfWidth={halfWidth} depth={roomDepth} roof={roof} lighting={lighting} />
        {!hasSideWings && <Curtains opening={screen.width + 0.24} span={roomWidth - 0.64} height={roof} />}
      </group>

      {/* ------------------------------------------------ Front screen apron & subwoofer riser */}
      <mesh position={worldPoint(screen, 0, 0.26, 0.68)} rotation-y={yaw} receiveShadow>
        <boxGeometry args={[roomWidth - 0.7, 0.52, 1.55]} />
        <meshStandardMaterial color="#1a1219" map={carpetMap} roughness={0.95} />
      </mesh>
      {boxAt(screen, 0, 0.535, 1.44, [roomWidth - 0.72, 0.035, 0.08], "#2d242a", {
        emissive: "#a06636",
        intensity: screening ? 0.14 : 0.45,
      })}

      {/* ------------------------------------------------ Front Wall acoustic panels */}
      {[-1, 1].map((side) =>
        boxAt(screen, side * (halfWidth - 1.2), roof / 2, -0.32, [2.1, roof - 0.4, 0.12], "#12101a", {}, `front-acoustic-${side}`),
      )}

      {/* ------------------------------------------------ Side Emergency Exits (front floor + upper rear side vomitory exits) */}
      {[-1, 1].map((side) => (
        <group key={`side-exit-${side}`}>
          {boxAt(
            screen,
            side * (halfWidth - 0.28),
            1.18,
            3.2,
            [0.08, 2.32, 1.12],
            "#111c1b",
            { metalness: 0.24 },
          )}
          {boxAt(
            screen,
            side * (halfWidth - 0.33),
            2.58,
            3.2,
            [0.08, 0.24, 0.78],
            "#b2e9c6",
            { emissive: "#2ee277", intensity: emergency ? 3.2 : 1.15 },
          )}
          {boxAt(
            screen,
            side * (halfWidth - 0.28),
            rearExitY - 0.35,
            sideExitDepth,
            [0.08, 2.28, 1.15],
            "#111c1b",
            { metalness: 0.24 },
          )}
          {boxAt(
            screen,
            side * (halfWidth - 0.33),
            rearExitY + 0.98,
            sideExitDepth,
            [0.08, 0.26, 0.84],
            "#b2e9c6",
            { emissive: "#2ee277", intensity: emergency ? 3.2 : 1.25 },
          )}
        </group>
      ))}

      {/* ------------------------------------------------ 4DX environmental side-wall effect columns */}
      {fxActive &&
        [0.32, 0.58].map((fraction, idx) =>
          [-1, 1].map((side) => (
            <group key={`4dx-fx-${idx}-${side}`}>
              {boxAt(
                screen,
                side * (halfWidth - 0.42),
                2.8,
                roomDepth * fraction,
                [0.24, 3.6, 0.32],
                "#18202c",
                { metalness: 0.45, emissive: "#38bdf8", intensity: technicalView ? 0.65 : 0.22 },
              )}
            </group>
          )),
        )}

      {/* ------------------------------------------------ Ceiling acoustic baffles + Atmos rails */}
      {baffleXs.map((x) => (
        <group key={`baffle-${x}`}>
          {boxAt(screen, x, roof - 0.15, roomDepth * 0.48, [0.85, 0.26, roomDepth * 0.88], "#100f18")}
          {boxAt(screen, x, roof - 0.3, roomDepth * 0.48, [0.06, 0.14, roomDepth * 0.78], "#181524")}
        </group>
      ))}
      {atmosActive &&
        atmosRailsX.map((x) =>
          boxAt(screen, x, roof - 0.22, roomDepth * 0.48, [0.14, 0.1, roomDepth * 0.72], "#161c22", { metalness: 0.45 }, `atmos-rail-${x}`),
        )}

      {/* ------------------------------------------------ Acoustic speakers (LCR hidden behind screen unless Technical View) */}
      {fixtures
        .filter((fixture) => fixture.role !== "front_lcr" || technicalView)
        .map((fixture) => (
          <Speaker
            key={fixture.id}
            position={fixture.position}
            aim={fixture.aim}
            role={fixture.role}
            scale={fixture.role === "subwoofer" ? 1.1 : fixture.role === "front_lcr" ? 0.95 : 0.82}
            technical={technicalView}
          />
        ))}

      {/* ------------------------------------------------ Elevated Rear Crossover Deck & Perimeter Guard Rails */}
      {(() => {
        const deckFront =
          circulation.maxRowDepth > 1.2
            ? Math.min(rearWallDepth - 1.3, Math.max(1.4, circulation.maxRowDepth - 0.15))
            : Math.max(1.4, rearWallDepth - 2.2);
        const deckDepth = Math.max(1.15, rearWallDepth - 0.14 - deckFront);
        const deckMidZ = deckFront + deckDepth / 2;
        const apronH = Math.max(0.24, rearExitY - 0.14);
        const aisleGapHalf = circulation.aisles.length
          ? Math.max(...circulation.aisles.map((aisle) => Math.abs((aisle.xLeft + aisle.xRight) / 2))) - 0.65
          : Math.min(3.6, halfWidth * 0.35);
        return (
          <group>
            {boxAt(screen, 0, apronH / 2, deckMidZ, [roomWidth - 0.68, apronH, deckDepth], "#141018", {}, "rear-deck-plinth")}
            <mesh position={worldPoint(screen, 0, rearExitY - 0.07, deckMidZ)} rotation-y={yaw} receiveShadow>
              <boxGeometry args={[roomWidth - 0.66, 0.14, deckDepth + 0.04]} />
              <meshStandardMaterial color="#2a161c" map={carpetMap} roughness={0.96} />
            </mesh>
            {boxAt(
              screen,
              0,
              rearExitY - 0.015,
              deckFront,
              [roomWidth - 0.72, 0.03, 0.07],
              "#2f2728",
              { emissive: emergency ? "#5ef5a3" : "#e8ab5e", intensity: screening ? 0.32 : 0.75 },
              "rear-deck-nosing",
            )}
            {aisleGapHalf > 1.2 && (
              <group>
                {boxAt(screen, 0, rearExitY + 0.94, deckFront + 0.06, [aisleGapHalf * 2, 0.045, 0.045], "#1e2730", { metalness: 0.55 }, "rear-rail-top")}
                {[-0.85, 0, 0.85].map((fraction) =>
                  boxAt(
                    screen,
                    fraction * aisleGapHalf,
                    rearExitY + 0.47,
                    deckFront + 0.06,
                    [0.04, 0.94, 0.04],
                    "#171e25",
                    { metalness: 0.55 },
                    `rear-rail-post-${fraction}`,
                  ),
                )}
              </group>
            )}
          </group>
        );
      })()}

      {/* ------------------------------------------------ Continuous Aisle Handrails & Front 1:12 ADA Ramps */}
      {circulation.aisles.map((aisle, idx) => {
        const dz = Math.max(1.2, aisle.endDepth - aisle.startDepth);
        const dy = Math.max(0.1, aisle.endY - aisle.startY);
        const slopeLen = Math.hypot(dz, dy);
        const slopeAngle = Math.atan2(dy, dz);
        const railX = aisle.xLeft < 0 ? aisle.xRight - 0.05 : aisle.xLeft + 0.05;
        const midZ = (aisle.startDepth + aisle.endDepth) / 2;
        const midY = (aisle.startY + aisle.endY) / 2 + 0.92;
        return (
          <group key={`aisle-rail-${idx}`}>
            <mesh position={worldPoint(screen, railX, midY, midZ)} rotation-y={yaw}>
              <group rotation-x={-slopeAngle}>
                <boxGeometry args={[0.042, 0.042, slopeLen]} />
                <meshStandardMaterial color="#232c35" roughness={0.42} metalness={0.62} />
              </group>
            </mesh>
            {[0.08, 0.36, 0.68, 0.96].map((t) =>
              boxAt(
                screen,
                railX,
                aisle.startY + dy * t + 0.46,
                aisle.startDepth + dz * t,
                [0.036, 0.92, 0.036],
                "#192129",
                { metalness: 0.58 },
                `rail-post-${idx}-${t}`,
              ),
            )}
          </group>
        );
      })}
      {circulation.ramps.map((ramp, idx) => {
        const len = Math.max(1.2, ramp.endDepth - ramp.startDepth);
        const slope = Math.atan2(ramp.topY, len);
        const midZ = (ramp.startDepth + ramp.endDepth) / 2;
        const midY = ramp.topY / 2;
        return (
          <group key={`ada-ramp-${idx}`}>
            <mesh position={worldPoint(screen, ramp.x, midY, midZ)} rotation-y={yaw}>
              <group rotation-x={-slope}>
                <boxGeometry args={[ramp.width, 0.08, Math.hypot(len, ramp.topY)]} />
                <meshStandardMaterial color="#281820" map={carpetMap} roughness={0.94} />
              </group>
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={worldPoint(screen, ramp.x + side * (ramp.width / 2 - 0.025), midY + 0.06, midZ)} rotation-y={yaw}>
                <group rotation-x={-slope}>
                  <boxGeometry args={[0.045, 0.065, Math.hypot(len, ramp.topY)]} />
                  <meshStandardMaterial color="#2b333b" roughness={0.5} metalness={0.45} />
                </group>
              </mesh>
            ))}
          </group>
        );
      })}

      {/* ------------------------------------------------ Enclosed Rear Acoustic Wall + Entry Doors + Fire Exits */}
      {boxAt(screen, 0, roof / 2, rearWallDepth - 0.08, [roomWidth - 0.4, roof, 0.16], "#12101a")}
      {[-halfWidth * 0.66, halfWidth * 0.66].map((x) => (
        <group key={`rear-rib-${x}`}>
          {boxAt(screen, x, roof * 0.5, rearWallDepth - 0.2, [roomWidth * 0.24, roof - 0.8, 0.08], "#191522")}
        </group>
      ))}
      {[-0.85, 0.85].map((x) => (
        <group key={`rear-exit-door-${x}`}>
          {boxAt(screen, x, rearExitY + 1.18, rearWallDepth - 0.2, [1.38, 2.36, 0.1], "#151d20", { metalness: 0.26 })}
          {boxAt(screen, x, rearExitY + 1.22, rearWallDepth - 0.26, [0.96, 1.9, 0.025], "#192622", {
            emissive: "#123a25",
            intensity: emergency ? 1.2 : 0.14,
          })}
        </group>
      ))}
      {boxAt(screen, 0, rearExitY + 2.52, rearWallDepth - 0.24, [1.75, 0.34, 0.12], "#b2e9c6", {
        emissive: "#2ee277",
        intensity: emergency ? 3.4 : 1.25,
      })}

      {/* ------------------------------------------------ Rear Projection Booth Window */}
      {boxAt(screen, 0, boothY + 0.98, rearWallDepth - 0.34, [5.8, 0.36, 0.32], "#11171b", { metalness: 0.3 })}
      {boxAt(screen, 0, boothY, rearWallDepth - 0.38, [2.2, 0.78, 0.42], "#0e1418", { metalness: 0.4 })}
      {boxAt(screen, 0, boothY, rearWallDepth - 0.6, [0.46, 0.42, 0.08], "#9ab6c6", {
        emissive: "#b7e5ff",
        intensity: screening ? 0.36 : 0.12,
      })}

      {/* ------------------------------------------------ Optional Technical View 4-Corner Projector Throw Frustum */}
      {technicalView && projectorFrustum && (
        <group position={worldPoint(screen, 0, 0, 0)} rotation-y={yaw}>
          <mesh geometry={projectorFrustum.surface}>
            <meshBasicMaterial color="#93c5fd" transparent opacity={0.075} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
          <lineSegments geometry={projectorFrustum.edges}>
            <lineBasicMaterial color="#7dd3fc" transparent opacity={0.34} toneMapped={false} />
          </lineSegments>
        </group>
      )}
    </group>
  );
}
