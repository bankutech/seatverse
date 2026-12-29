import { useEffect, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { paintedSurface, softLight, useSurface } from "./surfaces";

const trainPoster = () => poster(true);
const housePoster = () => poster(false);

function sign() {
  return paintedSurface(1536, 320, ctx => {
    ctx.fillStyle = "#130e17";
    ctx.fillRect(0, 0, 1536, 320);
    ctx.textAlign = "center";
    ctx.shadowBlur = 28;
    ctx.shadowColor = "#ff7630";
    ctx.fillStyle = "#fff1c9";
    ctx.font = "154px Georgia, serif";
    ctx.fillText("S E A T V E R S E", 768, 183);
    ctx.font = "bold 45px Arial";
    ctx.fillStyle = "#ffce91";
    ctx.fillText("C   I   N   E   M   A", 768, 270);
    for (const x of [130, 990]) ctx.fillRect(x, 251, 416, 3);
  });
}

function bulbs() {
  return paintedSurface(1024, 80, ctx => {
    ctx.fillStyle = "#492312";
    ctx.fillRect(0, 0, 1024, 80);
    ctx.shadowColor = "#ff8d27";
    ctx.shadowBlur = 22;
    ctx.fillStyle = "#ffefb6";
    for (let x = 16; x < 1024; x += 32) for (const y of [21, 59]) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Only the exterior camera needs the panorama. Keep a plain dusk sky while the image loads. */
export function CinemaSkyline() {
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useEffect(() => {
    const sky = material.current;
    if (!sky) return;
    let mounted = true;
    const map = new THREE.TextureLoader().load("/square.png", texture => {
      if (!mounted) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.MirroredRepeatWrapping;
      texture.repeat.x = -3;
      sky.map = texture;
      sky.color.setScalar(0.6);
      sky.needsUpdate = true;
    });
    return () => { mounted = false; map.dispose(); };
  }, []);
  return <mesh>
    <cylinderGeometry args={[420, 420, 296, 96, 1, true]} />
    <meshBasicMaterial ref={material} color="#16182a" side={THREE.BackSide} toneMapped={false} fog={false} />
  </mesh>;
}

function stone() {
  return paintedSurface(1024, 1024, ctx => {
    ctx.fillStyle = "#16151e";
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 6; i++) {
      const x = [348, 395, 465, 559, 629, 676][i];
      ctx.save();
      ctx.translate(512 + (x - 512) * 0.84, 444);
      ctx.scale(0.34, 1);
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 175);
      glow.addColorStop(0, "#ef853784");
      glow.addColorStop(1, "#ef853700");
      ctx.fillStyle = glow;
      ctx.fillRect(-175, -175, 350, 350);
      ctx.restore();
    }
    for (let y = 0; y < 1024; y += 18) for (let x = 0; x < 1024; x += 36) {
      ctx.strokeStyle = "#05050a46";
      ctx.strokeRect(x + (y % 36), y, 36, 18);
    }
  });
}

function poster(nightTrain: boolean) {
  return paintedSurface(384, 624, ctx => {
    const sky = ctx.createLinearGradient(0, 0, 0, 480);
    sky.addColorStop(0, "#102039");
    sky.addColorStop(0.65, "#ff9349");
    sky.addColorStop(1, "#210e25");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 384, 624);
    ctx.fillStyle = "#fff2cd";
    ctx.beginPath();
    ctx.arc(192, 250, 108, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ["#903548", "#562039", "#110f21"][i];
      ctx.beginPath();
      ctx.moveTo(0, 624);
      for (let x = 0; x <= 384; x++) ctx.lineTo(x, 270 + i * 55 + Math.sin(x / 57 + i) * 40 + Math.sin(x / 13) * 9);
      ctx.lineTo(384, 624);
      ctx.fill();
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff1cd";
    ctx.font = "bold 26px Arial";
    ctx.fillText("N O W   S H O W I N G", 192, 70);
    ctx.font = "48px Georgia";
    ctx.fillText(nightTrain ? "NIGHT TRAIN" : "SEATVERSE", 192, 485);
    ctx.fillText(nightTrain ? "TO OSLO" : "CINEMA", 192, 545);
  });
}

export function Marquee({ halfWidth, roof, nightTrain }: { nightTrain?: boolean; halfWidth: number; roof: number }) {
  const name = useSurface(sign), lamps = useSurface(bulbs), pavement = useSurface(stone);
  const halo = useSurface(softLight), print = useSurface(nightTrain ? trainPoster : housePoster);
  const width = Math.max(5.5, halfWidth * 1.56);
  return <group>
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 4]}>
      <circleGeometry args={[48, 64]} />
      <meshBasicMaterial color="#16151e" toneMapped={false} />
    </mesh>
    <mesh rotation-x={-Math.PI / 2} position={[0, -0.015, 4]}>
      <planeGeometry args={[48, 48]} />
      <meshBasicMaterial map={pavement} toneMapped={false} />
    </mesh>
    <RoundedBox args={[width, 0.52, 2.68]} radius={0.22} smoothness={3} position={[0, 3.42, 1.12]}>
      <meshStandardMaterial color="#7d4526" metalness={0.32} roughness={0.45} />
    </RoundedBox>
    <mesh position={[0, 3.42, 2.47]}>
      <planeGeometry args={[width - 0.44, 0.38]} />
      <meshBasicMaterial map={lamps} toneMapped={false} />
    </mesh>
    <mesh position={[0, 4.95, 0.18]}>
      <planeGeometry args={[Math.min(width, 10.2), 2.18]} />
      <meshBasicMaterial map={name} toneMapped={false} />
    </mesh>
    {[-1, 1].map(side => <group key={side}>
      {[0, 1, 2].map(i => <mesh key={i} position={[side * (halfWidth - 0.32 - i * 0.23), roof / 2, 0.13]}>
        <cylinderGeometry args={[0.042, 0.042, roof * 0.92 - i * 0.42, 10]} />
        <meshBasicMaterial color="#ffb058" toneMapped={false} />
      </mesh>)}
      <group position={[side * halfWidth * 0.59, 1.67, 0.19]}>
        <RoundedBox args={[1.74, 2.66, 0.22]} radius={0.07}>
          <meshStandardMaterial color="#ba8b52" metalness={0.48} roughness={0.4} />
        </RoundedBox>
        <mesh position={[0, 0, 0.12]}>
          <planeGeometry args={[1.48, 2.4]} />
          <meshBasicMaterial map={print} toneMapped={false} />
        </mesh>
      </group>
      {[2.35, width * 0.48].map(x => <group key={x} position={[side * x, 1.64, 1.65]}>
        <mesh><cylinderGeometry args={[0.093, 0.14, 3.12, 20]} /><meshStandardMaterial color="#c89968" metalness={0.44} /></mesh>
        <sprite position={[0, 1.42, 0.1]} scale={[2.1, 1.6, 1]}>
          <spriteMaterial map={halo} blending={THREE.AdditiveBlending} depthWrite={false} color="#ffa144" />
        </sprite>
      </group>)}
      <pointLight color="#ffac5c" position={[side * 4, 2.92, 1.24]} intensity={10} distance={5} />
    </group>)}
    {[-0.23, 0, 0.23].map(y => <mesh key={y} position={[0, roof - 0.5 + y, 0.15]}>
      <boxGeometry args={[halfWidth * 2 - 2, 0.042, 0.08]} />
      <meshBasicMaterial color="#ffab58" toneMapped={false} />
    </mesh>)}
  </group>;
}
