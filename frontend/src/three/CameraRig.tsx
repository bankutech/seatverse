import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { Seat, VenueConfig } from "../lib/types";
import {
  cinemaPresetPose,
  clampFov,
  clampPitch,
  clampToEnclosure,
  ENCLOSURE_MARGIN,
  eyePosition,
  orbitLimits,
  exteriorPose,
  overviewPose,
  SEAT_VIEW_FOV,
  seatViewAngles,
  type CinemaCameraPreset,
} from "../venue-engine/camera";

interface CameraRigProps {
  config: VenueConfig;
  previewSeat: Seat | null;
  autoRotate?: boolean;
  exteriorView?: boolean;
  cameraPreset?: CinemaCameraPreset;
  /** Change this number to fly back to the overview (used by the "Reset view" button). */
  resetToken?: number;
}

interface Flight {
  fromPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromFov: number;
  toPos: THREE.Vector3;
  toQuat: THREE.Quaternion;
  toFov: number;
  toTarget?: THREE.Vector3;
  start: number;
  duration: number;
  toSeat: boolean;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const LOOK_MATRIX = new THREE.Matrix4();

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const nowSeconds = (): number => performance.now() / 1000;
function softwareRendering(gl: THREE.WebGLRenderer) {
  const context = gl.getContext();
  const ext = context.getExtension("WEBGL_debug_renderer_info");
  return ext && /swiftshader|llvmpipe|software/i.test(context.getParameter(ext.UNMASKED_RENDERER_WEBGL));
}

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/**
 * One rig controls both camera modes:
 *  - overview: OrbitControls around the venue
 *  - seat view: camera fixed at the seat's eye point, pointer / touch / keyboard free-look, FOV zoom
 * Mode changes are animated flights (position lerp + quaternion slerp + FOV lerp).
 */
export function CameraRig({
  config,
  previewSeat,
  autoRotate = false,
  exteriorView = false,
  cameraPreset = "overview",
  resetToken = 0,
}: CameraRigProps) {
  const { camera, gl, size, invalidate } = useThree();
  const aspect = size.width / Math.max(1, size.height);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const previousReset = useRef(resetToken);
  const previousPreset = useRef<CinemaCameraPreset>(cameraPreset);
  const overview = useMemo(() => {
    const pose = config.type === "cinema" ? cinemaPresetPose(config, cameraPreset) : overviewPose(config);
    if (config.type === "stadium" && aspect < 1.1) pose.fov = Math.min(96, 62 / Math.sqrt(aspect));
    if (config.type === "cinema" && aspect < 0.93) pose.fov = Math.min(86, pose.fov / Math.sqrt(aspect));
    return pose;
  }, [config, aspect, cameraPreset]);
  const exterior = useMemo(() => {
    const pose = exteriorPose(config);
    if (aspect < 1.34) pose.fov = Math.min(104, 2 * THREE.MathUtils.radToDeg(Math.atan(0.61 / aspect)));
    return pose;
  }, [config, aspect]);
  const facadeAngle = Math.atan2(exterior.position[0] - exterior.target[0], exterior.position[2] - exterior.target[2]);
  const outside = exteriorView && config.type !== "cinema" && config.type !== "theatre";
  const resetPose = outside ? exterior : overview;
  const limits = useMemo(() => orbitLimits(config), [config]);

  const previousConfig = useRef<VenueConfig | null>(null);
  const previousGeometryKey = useRef<string | null>(null);
  const previousSeatId = useRef<number | null>(null);
  const venueGeometryKey = `${config.type}:${config.enclosure.half_width}:${config.enclosure.half_depth}:${config.enclosure.roof_height}:${config.levels.length}`;
  const seatMode = useRef(false);
  const saved = useRef<{ position: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const flight = useRef<Flight | null>(null);
  const look = useRef({ yaw: 0, pitch: 0, fov: SEAT_VIEW_FOV });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; fov: number } | null>(null);
  const [orbitEnabled, setOrbitEnabled] = useState(true);
  const previousExterior = useRef(exteriorView);
  const userInteracted = useRef(false);

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || seatMode.current || flight.current) return;
    if (previousConfig.current === config) {
      camera.fov = (previousExterior.current ? exterior : overview).fov;
    }
    camera.updateProjectionMatrix();
  }, [camera, config, exterior, overview]);

  // Reset to the overview only when the physical venue shell changes (preserve pose across format switches).
  useEffect(() => {
    if (previousGeometryKey.current === venueGeometryKey) {
      previousConfig.current = config;
      return;
    }
    previousGeometryKey.current = venueGeometryKey;
    previousConfig.current = config;
    seatMode.current = false;
    saved.current = null;
    flight.current = null;
    setOrbitEnabled(true);
    const pose = exteriorView && config.type === "cinema" ? exterior : overview;
    previousExterior.current = exteriorView;
    camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(pose.target[0], pose.target[1], pose.target[2]);
      controls.enabled = true;
      controls.update();
    }
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
  }, [config, venueGeometryKey, camera, exterior, exteriorView, overview]);

  // Start the flight when the previewed seat or exterior view changes.
  useEffect(() => {
    if (previousGeometryKey.current !== venueGeometryKey) return;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const instant = prefersReducedMotion() || softwareRendering(gl);
    invalidate();
    if (previewSeat) {
      const sameSeat = previousSeatId.current === previewSeat.id && seatMode.current;
      previousSeatId.current = previewSeat.id;
      if (!seatMode.current && !flight.current) {
        const controls = controlsRef.current;
        saved.current = controls
          ? { position: camera.position.clone(), target: controls.target.clone() }
          : {
              position: new THREE.Vector3(overview.position[0], overview.position[1], overview.position[2]),
              target: new THREE.Vector3(overview.target[0], overview.target[1], overview.target[2]),
            };
      }
      const eye = eyePosition(previewSeat);
      const angles = seatViewAngles(previewSeat, config);
      look.current = { yaw: angles.yaw, pitch: angles.pitch, fov: SEAT_VIEW_FOV };
      const toQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(angles.pitch, angles.yaw, 0, "YXZ"));
      flight.current = {
        fromPos: camera.position.clone(),
        fromQuat: camera.quaternion.clone(),
        fromFov: camera.fov,
        toPos: new THREE.Vector3(eye[0], eye[1], eye[2]),
        toQuat,
        toFov: SEAT_VIEW_FOV,
        start: nowSeconds(),
        duration: instant ? 0.001 : sameSeat ? 0.42 : seatMode.current ? 0.9 : 1.35,
        toSeat: true,
      };
      setOrbitEnabled(false);
      if (controlsRef.current) controlsRef.current.enabled = false;
    } else if (seatMode.current || flight.current?.toSeat || previousExterior.current !== exteriorView) {
      previousSeatId.current = null;
      const targetPose = exteriorView && config.type === "cinema" ? exterior : overview;
      const changingView = previousExterior.current !== exteriorView;
      if (!seatMode.current && !flight.current?.toSeat && !changingView) return;
      const back = changingView
        ? {
            position: new THREE.Vector3(targetPose.position[0], targetPose.position[1], targetPose.position[2]),
            target: new THREE.Vector3(targetPose.target[0], targetPose.target[1], targetPose.target[2]),
          }
        : saved.current ?? {
            position: new THREE.Vector3(targetPose.position[0], targetPose.position[1], targetPose.position[2]),
            target: new THREE.Vector3(targetPose.target[0], targetPose.target[1], targetPose.target[2]),
          };
      LOOK_MATRIX.lookAt(back.position, back.target, UP_AXIS);
      flight.current = {
        fromPos: camera.position.clone(),
        fromQuat: camera.quaternion.clone(),
        fromFov: camera.fov,
        toPos: back.position.clone(),
        toQuat: new THREE.Quaternion().setFromRotationMatrix(LOOK_MATRIX),
        toFov: targetPose.fov,
        toTarget: back.target.clone(),
        start: nowSeconds(),
        duration: instant ? 0.001 : changingView ? 1.05 : 1.15,
        toSeat: false,
      };
      previousExterior.current = exteriorView;
      if (controlsRef.current) controlsRef.current.enabled = false;
    }
  }, [gl, previewSeat, config, venueGeometryKey, camera, exterior, exteriorView, overview, invalidate]);

  // "Reset view" or Cinema camera preset change: fly smoothly inside the auditorium.
  useEffect(() => {
    const resetChanged = previousReset.current !== resetToken;
    const presetChanged = previousPreset.current !== cameraPreset;
    if (!resetChanged && !presetChanged) return;
    previousReset.current = resetToken;
    previousPreset.current = cameraPreset;
    if (seatMode.current || flight.current?.toSeat) return;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const instant = prefersReducedMotion() || softwareRendering(gl);
    invalidate();
    LOOK_MATRIX.lookAt(
      new THREE.Vector3(resetPose.position[0], resetPose.position[1], resetPose.position[2]),
      new THREE.Vector3(resetPose.target[0], resetPose.target[1], resetPose.target[2]),
      UP_AXIS,
    );
    saved.current = null;
    userInteracted.current = false;
    flight.current = {
      fromPos: camera.position.clone(),
      fromQuat: camera.quaternion.clone(),
      fromFov: camera.fov,
      toPos: new THREE.Vector3(resetPose.position[0], resetPose.position[1], resetPose.position[2]),
      toQuat: new THREE.Quaternion().setFromRotationMatrix(LOOK_MATRIX),
      toFov: resetPose.fov,
      toTarget: new THREE.Vector3(resetPose.target[0], resetPose.target[1], resetPose.target[2]),
      start: nowSeconds(),
      duration: instant ? 0.001 : 0.78,
      toSeat: false,
    };
    if (controlsRef.current) controlsRef.current.enabled = false;
  }, [gl, resetToken, cameraPreset, camera, resetPose, invalidate]);

  useFrame((state) => {
    if (!(state.camera instanceof THREE.PerspectiveCamera)) return;
    const perspective = state.camera;
    const active = flight.current;
    if (active) {
      const t = Math.min(1, Math.max(0, (nowSeconds() - active.start) / active.duration));
      state.invalidate();
      const eased = ease(t);
      perspective.position.lerpVectors(active.fromPos, active.toPos, eased);
      perspective.quaternion.slerpQuaternions(active.fromQuat, active.toQuat, eased);
      perspective.fov = active.fromFov + (active.toFov - active.fromFov) * eased;
      perspective.updateProjectionMatrix();
      if (t >= 1) {
        flight.current = null;
        seatMode.current = active.toSeat;
        if (!active.toSeat) {
          const controls = controlsRef.current;
          const target = active.toTarget ?? saved.current?.target;
          if (controls && target) {
            controls.target.copy(target);
            controls.enabled = true;
            controls.update();
          }
          setOrbitEnabled(true);
        }
      }
      return;
    }
    if (!flight.current && !seatMode.current && autoRotate && config.enclosure.roof && !userInteracted.current) {
      const swayX = Math.sin(state.clock.elapsedTime * 0.22) * (config.enclosure.half_width * 0.2);
      perspective.position.set(overview.position[0] + swayX, overview.position[1], overview.position[2]);
      const controls = controlsRef.current;
      if (controls) {
        controls.target.set(overview.target[0], overview.target[1], overview.target[2]);
        controls.update();
      }
      return;
    }
    if (seatMode.current && previewSeat) {
      const eye = eyePosition(previewSeat);
      perspective.position.set(eye[0], eye[1], eye[2]);
      perspective.rotation.order = "YXZ";
      perspective.rotation.set(look.current.pitch, look.current.yaw, 0);
      if (Math.abs(perspective.fov - look.current.fov) > 0.01) {
        perspective.fov = look.current.fov;
        perspective.updateProjectionMatrix();
      }
      return;
    }
    // Overview of a roofed venue: orbit and zoom may never take the camera outside the building.
    if (!seatMode.current && !outside && !autoRotate && config.enclosure.roof) {
      const margin = config.type === "cinema" ? 0.85 : ENCLOSURE_MARGIN;
      const pos = perspective.position;
      const [x, y, z] = clampToEnclosure(config, [pos.x, pos.y, pos.z], margin);
      if (x !== pos.x || y !== pos.y || z !== pos.z) {
        pos.set(x, y, z);
      }
      const controls = controlsRef.current;
      if (controls) {
        const [tx, ty, tz] = clampToEnclosure(config, [controls.target.x, controls.target.y, controls.target.z], 0.45);
        if (tx !== controls.target.x || ty !== controls.target.y || tz !== controls.target.z) {
          controls.target.set(tx, ty, tz);
        }
        perspective.lookAt(controls.target);
      }
    }
  });

  // Free-look input while seated: drag, touch drag, pinch zoom, wheel zoom, arrow keys.
  useEffect(() => {
    const el = gl.domElement;
    const activePointers = pointers.current;
    const seated = () => seatMode.current && !flight.current;

    const onPointerDown = (event: PointerEvent) => {
      if (!seated()) return;
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activePointers.size === 2) {
        const [a, b] = Array.from(activePointers.values());
        pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, fov: look.current.fov };
      }
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // ignore unsupported capture
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!seated()) return;
      const previous = activePointers.get(event.pointerId);
      if (!previous) return;
      invalidate();
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activePointers.size === 2 && pinch.current) {
        const [a, b] = Array.from(activePointers.values());
        const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        look.current.fov = clampFov(pinch.current.fov * (pinch.current.distance / distance));
        return;
      }
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      look.current.yaw -= dx * 0.0034;
      look.current.pitch = clampPitch(look.current.pitch - dy * 0.0029);
    };
    const onPointerUp = (event: PointerEvent) => {
      activePointers.delete(event.pointerId);
      if (activePointers.size < 2) pinch.current = null;
      try {
        if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
      } catch {
        // ignore unsupported release
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (!seated()) return;
      event.preventDefault();
      invalidate();
      look.current.fov = clampFov(look.current.fov + event.deltaY * 0.018);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!seated()) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key.startsWith("Arrow")) invalidate();
      const step = event.shiftKey ? 0.12 : 0.05;
      if (event.key === "ArrowLeft") {
        look.current.yaw += step;
        event.preventDefault();
      } else if (event.key === "ArrowRight") {
        look.current.yaw -= step;
        event.preventDefault();
      } else if (event.key === "ArrowUp") {
        look.current.pitch = clampPitch(look.current.pitch + step);
        event.preventDefault();
      } else if (event.key === "ArrowDown") {
        look.current.pitch = clampPitch(look.current.pitch - step);
        event.preventDefault();
      }
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      for (const pointerId of activePointers.keys()) {
        try {
          if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
        } catch {
          // ignore unsupported release
        }
      }
      activePointers.clear();
      pinch.current = null;
      flight.current = null;
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [gl, invalidate]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={orbitEnabled}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.8}
      enablePan={!outside && config.type !== "cinema"}
      minDistance={outside ? 5 : limits.minDistance}
      maxDistance={outside ? Math.max(24, config.enclosure.half_width * 3) : autoRotate && config.enclosure.roof ? config.enclosure.half_depth * 0.96 : limits.maxDistance}
      minPolarAngle={outside ? 1.02 : config.type === "cinema" ? 0.2 : 0}
      maxPolarAngle={outside ? Math.PI / 2 + Math.asin(Math.max(0, exterior.target[1] - 0.7) / Math.max(24, config.enclosure.half_width * 3)) : config.type === "cinema" ? Math.PI * 0.475 : limits.maxPolarAngle}
      minAzimuthAngle={outside ? facadeAngle - 0.7 : autoRotate && config.enclosure.roof ? -0.42 : -Infinity}
      maxAzimuthAngle={outside ? facadeAngle + 0.7 : autoRotate && config.enclosure.roof ? 0.42 : Infinity}
      autoRotate={autoRotate && !config.enclosure.roof}
      autoRotateSpeed={0.45}
      onStart={() => {
        userInteracted.current = true;
      }}
    />
  );
}
