import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { Inventory, Seat, VenueConfig } from "../lib/types";
import { eyePosition, SEAT_VIEW_FOV, seatViewAngles } from "../venue-engine/camera";
import { Architecture } from "./Architecture";
import { SeatInstances } from "./SeatInstances";
import { SceneEnvironment } from "./SceneEnvironment";
import { defaultLightingForVenue } from "./lighting";

interface VenueCanvasProps {
  children: React.ReactNode;
  className?: string;
  dpr?: [number, number];
  shadows?: boolean;
  fov?: number;
  frameloop?: "always" | "demand" | "never";
}

/** Handles WebGL context loss/restoration and ensures render lists are released on unmount. */
class RendererBoundary extends Component<{children: React.ReactNode; fallback: React.ReactNode}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function CanvasLifecycle({ onLoss }: { onLoss: () => void }) {
  const { gl, invalidate } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      onLoss();
    };
    const onContextRestored = () => {
      gl.resetState();
      invalidate();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") invalidate();
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.renderLists?.dispose?.();
    };
  }, [gl, invalidate, onLoss]);

  return null;
}

let cachedWebGL2: boolean | null = null;

export function supportsWebGL2(): boolean {
  if (cachedWebGL2 !== null) return cachedWebGL2;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("webgl2");
    cachedWebGL2 = Boolean(ctx);
    ctx?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    cachedWebGL2 = false;
  }
  return cachedWebGL2;
}

/** Shared R3F canvas setup: capped pixel ratio, ACES tone mapping, high-performance GL context. */
export function VenueCanvas({
  children,
  className,
  dpr = [1, 1.75],
  shadows = true,
  fov = 45,
  frameloop = "always",
}: VenueCanvasProps) {
  const [retryKey, setRetryKey] = useState(0);
  const [lost, setLost] = useState(false);
  const [ready, setReady] = useState(false);
  const failure = (
    <div className={className}>
      <div className="sv-render-status" role="alert">
        <strong>{lost ? "3D connection interrupted" : "3D preview unavailable"}</strong>
        <p>Seat details remain available in the list.</p>
        <button className="sv-btn sv-btn--ghost" onClick={() => {
          cachedWebGL2 = null;
          setReady(false);
          setLost(false);
          setRetryKey(k => k + 1);
        }}>Retry 3D preview</button>
      </div>
    </div>
  );
  if (lost) return failure;
  return (
    <RendererBoundary key={retryKey} fallback={failure}>
    {!ready && <span className="sv-render-progress" role="status">Preparing 3D view...</span>}
    <Canvas
      key={retryKey}
      className={className}
      dpr={dpr}
      shadows={shadows}
      frameloop={frameloop}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      camera={{ fov, near: 0.08, far: 1600, position: [0, 30, 90] }}
      fallback={failure}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.06;
        if (shadows) gl.shadowMap.type = THREE.PCFShadowMap;
      }}
    >
      <CanvasLifecycle onLoss={() => setLost(true)} />
      {frameloop === "always" && <AdaptiveResolution ceiling={dpr[1]} />}
      <Suspense fallback={null}>{children}<FirstFrame onReady={setReady} /></Suspense>
    </Canvas>
    </RendererBoundary>
  );
}

function FirstFrame({onReady}: {onReady: (ready: boolean) => void}) {
  const { gl } = useThree();
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!gl.getContext().isContextLost()) {
        gl.domElement.dataset.rendered = "true";
        onReady(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [gl, onReady]);
  return null;
}

function AdaptiveResolution({ ceiling }: { ceiling: number }) {
  const sample = useRef({ elapsed: 0, frames: 0 });
  useFrame(({ viewport, setDpr }, delta) => {
    if (document.hidden || delta <= 0) return;
    const windowSample = sample.current;
    windowSample.elapsed += Math.min(delta, 0.25);
    windowSample.frames++;
    if (windowSample.elapsed < 2) return;
    const fps = windowSample.frames / windowSample.elapsed;
    sample.current = { elapsed: 0, frames: 0 };
    const current = viewport.dpr;
    const next = fps < 26 ? Math.max(0.75, current - 0.25)
      : fps > 52 ? Math.min(devicePixelRatio, ceiling, current + 0.125) : current;
    if (next !== current) setDpr(next);
  });
  return null;
}

function FixedSeatCamera({ seat, config }: { seat: Seat; config: VenueConfig }) {
  const { camera, invalidate } = useThree();
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const eye = eyePosition(seat);
    const angles = seatViewAngles(seat, config);
    camera.position.set(eye[0], eye[1], eye[2]);
    camera.rotation.order = "YXZ";
    camera.rotation.set(angles.pitch, angles.yaw, 0);
    camera.fov = SEAT_VIEW_FOV;
    camera.near = 0.06;
    const span = Math.max(config.enclosure.half_width, config.enclosure.half_depth);
    camera.far = Math.max(500, span * 8);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, seat, config]);
  return null;
}

/**
 * Small venue canvas rendered from one seat's eye point.
 * Used on the compare page so every perspective is the real geometry view.
 */
export function SeatMiniCanvas({ seat, config, eventSlug, inventory, cinemaFormat, sceneLighting }: { sceneLighting?: ReturnType<typeof defaultLightingForVenue>; cinemaFormat?: string; inventory?: Inventory; eventSlug?: string; seat: Seat; config: VenueConfig }) {
  const lighting = sceneLighting ?? defaultLightingForVenue(config.type);
  const nearbySeats = useMemo(() => {
    if (!inventory) return null;
    if (inventory.seats.length < 1000) return inventory.seats;
    const radiusSq = 22 * 22;
    return inventory.seats.filter((candidate) => {
      const dx = candidate.x - seat.x;
      const dz = candidate.z - seat.z;
      return dx * dx + dz * dz <= radiusSq;
    });
  }, [inventory, seat.x, seat.z]);

  return (
    <VenueCanvas className="sv-mini-canvas" dpr={[1, 1.25]} shadows={false} fov={SEAT_VIEW_FOV} frameloop="demand">
      <SceneEnvironment config={config} shadows={false} lighting={lighting} />
      <Architecture cinemaFormat={cinemaFormat} eventSlug={eventSlug} config={config} castShadows={false} lighting={lighting} />
      {inventory && nearbySeats && nearbySeats.length > 0 && (
        <SeatInstances fabricPalette={!!cinemaFormat} seats={nearbySeats} priceCategories={inventory.priceCategories} venueType={config.type}
          interactive={false} selectedIds={[seat.id]} hoveredId={null} />
      )}
      <FixedSeatCamera seat={seat} config={config} />
    </VenueCanvas>
  );
}
