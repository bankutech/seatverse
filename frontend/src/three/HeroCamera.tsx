import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PerspectiveCamera, Vector3 } from "three";
import { eyePosition, focusPoint, overviewPose, SEAT_VIEW_FOV } from "../venue-engine/camera";
import type { Seat, VenueConfig } from "../lib/types";

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

export function HeroCamera({ seat, config }: { seat: Seat | null; config: VenueConfig }) {
  const { camera, invalidate, gl } = useThree();
  const target = useRef(new Vector3());
  const start = useRef(new Vector3());
  const lookCurrent = useRef(new Vector3());
  const lookStart = useRef(new Vector3());
  const lookTarget = useRef(new Vector3());
  const flightStart = useRef(0);
  const flightDuration = useRef(1250);
  const scroll = useRef(0);
  const reduced = useRef(false);
  const fromFov = useRef(50);
  const arcHeight = useRef(0);
  const initialized = useRef(false);
  const flying = useRef(false);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => {
      reduced.current = motion.matches;
      const rect = gl.domElement.getBoundingClientRect();
      scroll.current = motion.matches
        ? 0
        : Math.max(0, Math.min(1, (-rect.top + 70) / Math.max(rect.height, 1)));
      if (rect.bottom > 0 && !flying.current) invalidate();
    };
    read();
    motion.addEventListener("change", read);
    window.addEventListener("scroll", read, { passive: true });
    return () => {
      motion.removeEventListener("change", read);
      window.removeEventListener("scroll", read);
    };
  }, [gl, invalidate]);

  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const overview = overviewPose(config);
    const [fx, fy, fz] = focusPoint(config);

    if (!initialized.current || camera.position.z > config.enclosure.half_depth) {
      camera.position.set(...overview.position);
      lookCurrent.current.set(fx, fy * 0.68, fz);
      initialized.current = true;
    }

    start.current.copy(camera.position);
    fromFov.current = camera.fov;
    target.current.set(...(seat ? eyePosition(seat) : overview.position));

    const dist = start.current.distanceTo(target.current);
    arcHeight.current = seat ? Math.min(1.6, dist * 0.1) : Math.min(1.2, dist * 0.08);
    flightDuration.current = dist < 0.2 ? 0 : Math.min(1450, Math.max(750, dist * 120));

    lookStart.current.copy(lookCurrent.current);
    lookTarget.current.set(fx, seat ? fy : fy * 0.68, fz);

    flightStart.current = performance.now();
    flying.current = !reduced.current && flightDuration.current > 0;
    invalidate();
  }, [seat, config, camera, invalidate]);

  useFrame(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const elapsed = performance.now() - flightStart.current;
    const rawT =
      reduced.current || flightDuration.current === 0
        ? 1
        : Math.min(1, elapsed / flightDuration.current);
    const k = easeInOutCubic(rawT);
    const s = seat ? 0 : scroll.current;

    camera.position.lerpVectors(start.current, target.current, k);
    if (!reduced.current && arcHeight.current > 0) {
      const lift = Math.sin(k * Math.PI) * arcHeight.current;
      const maxCeiling = config.enclosure.roof_height - 0.8;
      camera.position.y = Math.min(maxCeiling, camera.position.y + lift);
    }

    if (!seat) {
      camera.position.z = Math.min(config.enclosure.half_depth - 0.8, camera.position.z - s * 1.8 * k);
      camera.position.y = Math.max(1.2, camera.position.y - s * 1.0 * k);
    }

    lookCurrent.current.lerpVectors(lookStart.current, lookTarget.current, k);
    camera.lookAt(lookCurrent.current);

    const targetFov = seat ? SEAT_VIEW_FOV : 49 - s * 3;
    camera.fov = fromFov.current + (targetFov - fromFov.current) * k;
    camera.updateProjectionMatrix();

    if (rawT < 1) {
      flying.current = true;
      invalidate();
    } else {
      flying.current = false;
    }
  });

  return null;
}
