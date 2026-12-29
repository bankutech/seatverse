import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import type { Seat } from "../lib/types";

interface MarkersProps {
  seats: Seat[];
  hoveredSeat: Seat | null;
}

/** Brass rings and floating pins that mark selected seats; a pale ring marks the hovered seat. */
export function Markers({ seats, hoveredSeat }: MarkersProps) {
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    invalidate();
  }, [seats, hoveredSeat?.id, invalidate]);

  return (
    <group>
      {seats.map((seat) => (
        <SelectedMarker key={seat.id} seat={seat} />
      ))}
      {hoveredSeat && (
        <mesh position={[hoveredSeat.x, hoveredSeat.y + 0.04, hoveredSeat.z]} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.38, 0.46, 28]} />
          <meshBasicMaterial color="#FFF1D6" transparent opacity={0.9} toneMapped={false} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function SelectedMarker({ seat }: { seat: Seat }) {
  const invalidate = useThree((state) => state.invalidate);
  const pinRef = useRef<THREE.Mesh>(null);
  const pulseUntilRef = useRef(0);

  useEffect(() => {
    pulseUntilRef.current = performance.now() + 650;
    invalidate();
  }, [seat.id, invalidate]);

  useFrame((state) => {
    const pin = pinRef.current;
    if (!pin) return;
    if (performance.now() < pulseUntilRef.current) {
      pin.position.y = 1.95 + Math.sin(state.clock.elapsedTime * 6.5 + seat.id) * 0.06;
      pin.rotation.y += 0.08;
      state.invalidate();
    } else {
      pin.position.y = 1.95;
    }
  });
  return (
    <group position={[seat.x, seat.y, seat.z]}>
      <mesh position={[0, 0.045, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.42, 0.52, 30]} />
        <meshBasicMaterial color="#F6B54B" toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh ref={pinRef} position={[0, 1.95, 0]}>
        <coneGeometry args={[0.15, 0.36, 4]} />
        <meshBasicMaterial color="#F6B54B" toneMapped={false} />
      </mesh>
    </group>
  );
}
