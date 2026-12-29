import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import type { VenueConfig } from "../lib/types";
import type { SceneLighting } from "./lighting";

interface SceneEnvironmentProps {
  config: VenueConfig;
  shadows: boolean;
  lighting: SceneLighting;
  category?: string;
  seated?: boolean;
  animateCue?: boolean;
}

const GEL_LIGHTS: Record<string, string> = {
  concert: "#ffd494",
  sport: "#b7f0cc",
  cinema: "#ffc4b4",
  theatre: "#ffd0d5",
  talk: "#baeae3",
};

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Background, fog and lighting rig shared by the main venue scene and the small seat-view canvases. */
export function SceneEnvironment({
  config,
  shadows,
  lighting,
  category,
  seated = false,
  animateCue = false,
}: SceneEnvironmentProps) {
  const span = Math.max(config.enclosure.half_width, config.enclosure.half_depth);
  const stage = config.stage;
  const targetRef = useRef<THREE.Object3D>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const lightA = useRef<THREE.SpotLight>(null);
  const lightB = useRef<THREE.SpotLight>(null);
  const pointRef = useRef<THREE.PointLight>(null);
  const screenPointRef = useRef<THREE.PointLight>(null);

  const levels = {
    open: { hemi: 0.9, key: 1.15, stage: config.type === "arena" ? 1 : 0.48, screen: 0.85 },
    preshow: { hemi: 0.36, key: 0.28, stage: 0.16, screen: 0.8 },
    screening: { hemi: 0.09, key: 0.05, stage: 0.04, screen: 1.25 },
    inspection: { hemi: 1.2, key: 1.3, stage: 0.28, screen: 0.72 },
    emergency: { hemi: 0.07, key: 0.02, stage: 0, screen: 0.18 },
  }[lighting];

  const cinema = config.type === "cinema";
  const outdoor = !config.enclosure.roof;
  const concert = config.type === "arena";
  const spotColor = (category && GEL_LIGHTS[category]) || "#ffd5a4";

  // Signature effects 1 & 2: opening an event dims the house while a spotlight finds the stage;
  // flying into a seat gently settles house light levels.
  const cueState = useRef({ elapsed: 0, settledScale: 1 });

  useEffect(() => {
    cueState.current.elapsed = animateCue && !prefersReducedMotion() ? 0 : 2;
  }, [config, animateCue]);

  useEffect(() => {
    if (lightA.current && targetRef.current) lightA.current.target = targetRef.current;
    if (lightB.current && targetRef.current) lightB.current.target = targetRef.current;
  }, [config]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.08);
    const reduced = prefersReducedMotion();
    if (!reduced && cueState.current.elapsed < 1.25) {
      cueState.current.elapsed = Math.min(1.25, cueState.current.elapsed + dt);
    }
    const cueT = reduced || !animateCue ? 1 : Math.min(1, cueState.current.elapsed / 1.15);
    const eased = 1 - (1 - cueT) ** 3;

    const targetSettle = seated ? 0.68 : 1;
    cueState.current.settledScale = reduced
      ? targetSettle
      : THREE.MathUtils.lerp(cueState.current.settledScale, targetSettle, 1 - Math.exp(-dt * 4.5));

    if (animateCue && (cueT < 1 || Math.abs(cueState.current.settledScale - targetSettle) > 0.01)) {
      state.invalidate();
    }
    const houseDim = THREE.MathUtils.lerp(1.42, 1, eased) * cueState.current.settledScale;
    const spotSweep = THREE.MathUtils.lerp(0.18, 1, eased);

    if (hemiRef.current) hemiRef.current.intensity = levels.hemi * houseDim * (cinema ? 1.6 : outdoor ? 1.95 : 1);
    if (keyRef.current) keyRef.current.intensity = levels.key * houseDim * (concert ? 0.62 : outdoor ? 2.1 : 1);
    if (lightA.current) lightA.current.intensity = 2600 * levels.stage * spotSweep;
    if (lightB.current) lightB.current.intensity = 2600 * levels.stage * spotSweep;
    if (pointRef.current) pointRef.current.intensity = 130 * levels.stage * spotSweep;
    if (screenPointRef.current) screenPointRef.current.intensity = (cinema ? 125 : 26) * levels.screen * spotSweep;

    if (stage && targetRef.current) {
      const [cx, cy, cz] = stage.center;
      const top = cy + stage.height + (stage.focus_height ?? 1);
      const sweepOffset = (1 - eased) * Math.min(span * 0.25, 10);
      targetRef.current.position.set(cx - sweepOffset * 0.6, top + sweepOffset * 0.3, cz + sweepOffset);
      targetRef.current.updateMatrixWorld();
    }
  });

  return (
    <>
      <color attach="background" args={[outdoor ? "#a4cdec" : "#0c0d14"]} />
      <fog attach="fog" args={[outdoor ? "#b8d8e5" : "#0c0d14", span * (outdoor ? 2.45 : 2.6), span * (outdoor ? 5.1 : 9)]} />
      <hemisphereLight ref={hemiRef} args={[cinema || concert ? "#e5e9ff" : "#dbe5fb", "#726578", levels.hemi]} />
      <directionalLight
        ref={keyRef}
        position={[span * 0.45, span * 1.15, span * 0.8]}
        intensity={levels.key}
        color={cinema ? "#ffd4bc" : concert ? "#abbdff" : "#ffe4c4"}
        castShadow={shadows}
        shadow-mapSize-width={512}
        shadow-mapSize-height={512}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-near={1}
        shadow-camera-far={span * 5}
        shadow-bias={-0.0005}
      />
      {cinema && <>
        <directionalLight position={[-4, 3, -8]} color="#79bcff" intensity={levels.screen * 1.45} />
        <pointLight
          position={[0, config.enclosure.roof_height - 1.2, 3]}
          color="#ffb477"
          intensity={lighting === "screening" ? 0 : levels.hemi * 32}
          distance={Math.max(18, span * 1.3)}
        />
      </>}
      {concert && <directionalLight position={[0, 4, -10]} color="#c9aaff" intensity={1.35} />}
      {stage &&
        (() => {
          const [cx, cy, cz] = stage.center;
          const top = cy + stage.height;
          return (
            <>
              <object3D ref={targetRef} position={[cx, top + (stage.focus_height ?? 1), cz]} />
              <spotLight
                ref={lightA}
                position={[cx - stage.width * 0.34, top + 10.2, cz + stage.depth * 0.35]}
                angle={0.5}
                penumbra={0.85}
                intensity={2600 * levels.stage}
                distance={span * 2.8}
                decay={1.7}
                color={spotColor}
              />
              <spotLight
                ref={lightB}
                position={[cx + stage.width * 0.34, top + 10.2, cz + stage.depth * 0.35]}
                angle={0.5}
                penumbra={0.85}
                intensity={2600 * levels.stage}
                distance={span * 2.8}
                decay={1.7}
                color={spotColor}
              />
              <pointLight
                ref={pointRef}
                position={[cx, top + 4.2, cz + stage.depth * 0.2]}
                intensity={130 * levels.stage}
                distance={span * 1.6}
                decay={1.7}
                color={spotColor}
              />
            </>
          );
        })()}
      {!stage && config.screens.length > 0 && (
        <pointLight
          ref={screenPointRef}
          position={[config.screens[0].center[0], config.screens[0].center[1], config.screens[0].center[2] + 2]}
          intensity={(cinema ? 125 : 26) * levels.screen}
          distance={span * 1.6}
          decay={1.8}
          color={cinema ? "#8aceff" : spotColor}
        />
      )}
    </>
  );
}
