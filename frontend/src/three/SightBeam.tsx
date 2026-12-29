import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { QUALITY_COLORS } from "../lib/colors";
import type { Seat, VenueConfig } from "../lib/types";
import { eyePosition, focusPoint } from "../venue-engine/camera";

/** A thin light beam from the previewed seat's eye to the viewing target, coloured by sightline quality. */
export function SightBeam({ seat, config }: { seat: Seat; config: VenueConfig }) {
  const eye = eyePosition(seat);
  const target = focusPoint(config);
  const quality = seat.sightline?.quality ?? "clear";
  const color = QUALITY_COLORS[quality] ?? "#F2B24C";

  const { lineGeometry, beam, length, midpoint, quaternion } = useMemo(() => {
    const from = new THREE.Vector3(...eye);
    const to = new THREE.Vector3(...target);
    const direction = new THREE.Vector3().subVectors(to, from);
    const distance = direction.length();
    const unit = direction.clone().normalize();
    const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
    // Cylinder is built along +Y; rotate it onto the eye -> target direction.
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
    return {
      lineGeometry: geometry,
      beam: { radiusTop: 0.03, radiusBottom: Math.max(0.35, distance * 0.016) },
      length: distance,
      midpoint: from.clone().addScaledVector(direction, 0.5),
      quaternion: rotation,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eye[0], eye[1], eye[2], target[0], target[1], target[2]]);

  useEffect(() => () => lineGeometry.dispose(), [lineGeometry]);

  return (
    <group>
      <line>
        <primitive object={lineGeometry} attach="geometry" />
        <lineBasicMaterial color={color} transparent opacity={0.7} depthWrite={false} />
      </line>
      <mesh position={midpoint} quaternion={quaternion}>
        <cylinderGeometry args={[beam.radiusTop, beam.radiusBottom, length, 12, 1, true]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.13}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[target[0], target[1], target[2]]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[1.1, 1.35, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}
