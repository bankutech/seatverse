import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { buildSeatModelGeometries, type SeatModelKind } from "../three/seatGeometry";

const MODEL_NAMES: Record<SeatModelKind, string> = {
  standard: "Standard",
  premium: "Premium",
  recliner: "Luxury recliner",
  vip: "VIP leather recliner",
  theatre: "Theatre",
  concert: "Concert",
  transfer: "Open-sided seat",
  accessible: "Accessible",
};

const MODELS = Object.keys(MODEL_NAMES) as SeatModelKind[];
type ViewName = "front" | "side" | "rear" | "three-quarter" | "close-up";

const VIEWS: Record<ViewName, { label: string; position: [number, number, number]; target: [number, number, number]; fov: number }> = {
  front: { label: "Front", position: [0, 1.08, 2.2], target: [0, 0.72, 0.02], fov: 43 },
  side: { label: "Side", position: [2.35, 1.08, 0.12], target: [0, 0.72, 0.02], fov: 43 },
  rear: { label: "Rear", position: [0, 1.08, -2.2], target: [0, 0.72, -0.05], fov: 43 },
  "three-quarter": { label: "Three-quarter", position: [1.6, 1.08, 1.72], target: [0, 0.72, 0.02], fov: 43 },
  "close-up": { label: "Close-up", position: [0.12, 0.96, 0.92], target: [0, 0.73, 0.08], fov: 34 },
};

function SeatAsset({ kind }: { kind: SeatModelKind }) {
  const geometry = useMemo(() => buildSeatModelGeometries(kind), [kind]);
  useEffect(() => () => {
    geometry.upholstery.dispose();
    geometry.shell.dispose();
    geometry.hardware.dispose();
    geometry.cupholders.dispose();
  }, [geometry]);
  const leather = kind === "vip";
  const shell = kind === "theatre" ? "#432b28" : kind === "concert" ? "#1c272b" : "#273238";
  return (
    <group>
      <mesh geometry={geometry.upholstery} castShadow receiveShadow>
        <meshStandardMaterial color={leather ? "#6f302b" : kind === "premium" ? "#526576" : "#35515d"} roughness={leather ? 0.62 : 0.88} metalness={0.01} />
      </mesh>
      <mesh geometry={geometry.shell} castShadow receiveShadow>
        <meshStandardMaterial color={shell} roughness={0.72} metalness={0.13} />
      </mesh>
      <mesh geometry={geometry.hardware} castShadow receiveShadow>
        <meshStandardMaterial color="#8d9698" roughness={0.36} metalness={0.72} />
      </mesh>
      <mesh geometry={geometry.cupholders} castShadow>
        <meshStandardMaterial color="#11191c" roughness={0.46} metalness={0.2} />
      </mesh>
    </group>
  );
}

function InspectionScene({ kind, view }: { kind: SeatModelKind; view: ViewName }) {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    invalidate();
  }, [invalidate, kind, view]);
  useEffect(() => () => {
    gl.renderLists?.dispose?.();
  }, [gl]);

  return (
    <>
      <color attach="background" args={["#10171b"]} />
      <hemisphereLight args={["#e5edf1", "#253037", 1.45]} />
      <directionalLight position={[3, 6, 5]} intensity={2.3} castShadow shadow-mapSize-width={512} shadow-mapSize-height={512} />
      <spotLight position={[-3, 4, 2]} intensity={48} distance={10} angle={0.58} penumbra={0.75} color="#ffe0b4" />
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, 0]} receiveShadow>
        <circleGeometry args={[4, 40]} />
        <meshStandardMaterial color="#202a2f" roughness={0.95} />
      </mesh>
      <gridHelper args={[6, 24, "#59646a", "#2c373c"]} position-y={0.012} />
      <SeatAsset kind={kind} />
      <PerspectiveCamera makeDefault position={VIEWS[view].position} fov={VIEWS[view].fov} near={0.03} far={40} />
      <OrbitControls makeDefault target={VIEWS[view].target} enablePan={false} minDistance={0.7} maxDistance={5} />
    </>
  );
}

export function SeatModelInspectionPage() {
  const [kind, setKind] = useState<SeatModelKind>("standard");
  const [view, setView] = useState<ViewName>("three-quarter");
  useEffect(() => {
    document.title = "Seat Model Inspection · SeatVerse 3D";
  }, []);

  return (
    <main className="sv-page sv-seatlab" data-testid="seat-model-inspection">
      <header className="sv-seatlab-head">
        <div>
          <p className="sv-eyebrow">Development view</p>
          <h1>Seat model inspection</h1>
          <p className="sv-lede">Check the full silhouette, support frame, upholstery, and armrest details.</p>
        </div>
        <span className="sv-seatlab-model">{MODEL_NAMES[kind]} · {VIEWS[view].label}</span>
      </header>
      <section className="sv-seatlab-toolbar" aria-label="Seat model and camera controls">
        <div role="group" aria-label="Seat model" className="sv-seatlab-options">
          {MODELS.map((model) => (
            <button key={model} type="button" className={`sv-btn sv-btn--small ${kind === model ? "sv-btn--primary" : "sv-btn--ghost"}`} aria-pressed={kind === model} onClick={() => setKind(model)}>
              {MODEL_NAMES[model]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Camera angle" className="sv-seatlab-options">
          {(Object.keys(VIEWS) as ViewName[]).map((name) => (
            <button key={name} type="button" className={`sv-btn sv-btn--small ${view === name ? "sv-btn--primary" : "sv-btn--ghost"}`} aria-pressed={view === name} onClick={() => setView(name)}>
              {VIEWS[name].label}
            </button>
          ))}
        </div>
      </section>
      <div className="sv-seatlab-canvas">
        <Canvas shadows dpr={[1, 1.25]} frameloop="demand" onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFShadowMap; }}>
          <InspectionScene kind={kind} view={view} />
        </Canvas>
      </div>
      <p className="sv-seatlab-note">Procedural Three.js inspection asset · metres · drag to orbit and scroll to zoom</p>
    </main>
  );
}
