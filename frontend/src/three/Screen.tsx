import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { paintedSurface } from "./surfaces";
import type { ScreenSpec } from "../lib/types";

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// kind: 0 = LED video wall, 1 = projection screen, 2 = scoreboard, 3 = ScreenX peripheral wing
const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTint;
  uniform float uKind;
  uniform float uPower;
  uniform float uFrontEdge;
  uniform float uTrailerActive;
  varying vec2 vUv;

  void main() {
    vec2 uv = vUv;
    vec3 col;
    if (uKind > 2.5) {
      // ScreenX side wall wrap: matches front screen edge illumination, fading smoothly down the auditorium walls.
      float frontDist = abs(uv.x - uFrontEdge);
      float along = pow(clamp(1.0 - frontDist * 0.82, 0.0, 1.0), 1.05);
      float vert = smoothstep(0.0, 0.1, uv.y) * (1.0 - smoothstep(0.9, 1.0, uv.y));
      float drift = 0.5 + 0.5 * sin(uv.y * 5.2 - uTime * (0.4 + 0.8 * uTrailerActive) + uv.x * 3.1);
      vec3 darkBase = vec3(0.055, 0.075, 0.105);
      vec3 ambient = mix(vec3(0.28, 0.38, 0.48), vec3(0.46, 0.58, 0.68), drift * 0.65);
      float liveBoost = mix(0.75, 1.18, uTrailerActive);
      col = mix(darkBase, ambient * liveBoost, along * vert);
    } else if (uKind > 1.5) {
      // Scoreboard: dark glass with slow horizontal scan bars and a bright band
      float bars = 0.5 + 0.5 * sin(uv.y * 34.0 - uTime * 0.25);
      float sweep = 1.0 - smoothstep(0.0, 0.12, abs(fract(uv.x - uTime * 0.045) - 0.5));
      float edge = smoothstep(0.0, 0.06, uv.x) * (1.0 - smoothstep(0.94, 1.0, uv.x)) * smoothstep(0.0, 0.08, uv.y) * (1.0 - smoothstep(0.92, 1.0, uv.y));
      col = vec3(0.015, 0.035, 0.045) + uTint * (0.06 + 0.16 * bars + 0.55 * sweep * bars) * edge;
    } else if (uKind > 0.5) {
      // Projection screen: soft, even, slightly cool light with a gentle vignette
      float vign = 1.0 - smoothstep(0.35, 1.25, length((uv - 0.5) * vec2(1.05, 1.25)));
      float breathe = 0.94 + 0.06 * sin(uTime * 0.35 + uv.x * 1.6);
      col = mix(vec3(0.10, 0.13, 0.16), uTint, 0.74 * vign * breathe);
    } else {
      // LED wall: warm stage-light bands drifting across a dark backdrop
      float wave = sin((uv.x * 2.4 - uTime * 0.05) * 6.2831 + sin(uv.y * 3.4 + uTime * 0.12) * 1.6);
      float band = smoothstep(-0.2, 0.95, wave);
      float horizon = exp(-pow((uv.y - 0.34) * 3.1, 2.0));
      float spark = 1.0 - smoothstep(0.0, 0.035, abs(fract(uv.x * 0.7 - uTime * 0.022) - 0.35));
      vec3 base = mix(vec3(0.025, 0.04, 0.055), uTint * 0.55, band * 0.75);
      base += uTint * horizon * 0.42 + vec3(1.0, 0.86, 0.66) * spark * 0.22;
      float grid = sin(uv.y * 310.0) * 0.06 + 0.94;
      col = (base * 1.38 + vec3(0.28, 0.075, 0.68) * (1.0 - band)) * grid;
    }
    gl_FragColor = vec4(col * uPower, 1.0);
  }
`;

const TINTS: Record<ScreenSpec["kind"], string> = {
  led: "#E39B52",
  projection: "#D8E5EC",
  scoreboard: "#7FB08C",
};

const KIND_INDEX: Record<ScreenSpec["kind"], number> = { led: 0, projection: 1, scoreboard: 2 };

const projectionImageCache = new Map<string, Promise<HTMLImageElement>>();

function loadProjectionImage(url: string): Promise<HTMLImageElement> {
  const cached = projectionImageCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    new THREE.ImageLoader().load(url, resolve, undefined, (err) => {
      projectionImageCache.delete(url);
      reject(err);
    });
  });
  projectionImageCache.set(url, promise);
  return promise;
}

function projectionSurface(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 288;
  const context = canvas.getContext("2d");
  if (context) {
    const base = context.createLinearGradient(0, 0, 0, canvas.height);
    base.addColorStop(0, "#cbd8df");
    base.addColorStop(0.52, "#aebfc8");
    base.addColorStop(1, "#748993");
    context.fillStyle = base;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const glow = context.createRadialGradient(canvas.width * 0.5, canvas.height * 0.46, 18, canvas.width * 0.5, canvas.height * 0.46, canvas.width * 0.75);
    glow.addColorStop(0, "rgba(245, 250, 252, 0.72)");
    glow.addColorStop(0.58, "rgba(224, 235, 241, 0.24)");
    glow.addColorStop(1, "rgba(14, 28, 36, 0.08)");
    context.fillStyle = glow;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

type TitleCard = "lecture" | "cricket";

function titleSurface(kind: TitleCard) {
  return paintedSurface(1024, 576, ctx => {
    ctx.fillStyle = "#0b2430";
    ctx.fillRect(0, 0, 1024, 576);
    if (kind === "cricket") {
      ctx.fillStyle = "#30ba8f";
      ctx.fillRect(0, 0, 1024, 94);
      ctx.textAlign = "center";
      ctx.font = "bold 52px Arial";
      ctx.fillStyle = "#071f27";
      ctx.fillText("MERIDIAN OVAL", 512, 67);
      ctx.fillStyle = "#ffcd71";
      ctx.font = "bold 127px Arial";
      ctx.fillText("DAY THREE", 512, 316);
      ctx.font = "bold 59px Arial";
      ctx.fillStyle = "#f6fbf8";
      ctx.fillText("TEST CRICKET", 512, 462);
      return;
    }
    for (let i = 0; i < 44; i++) {
      ctx.strokeStyle = i < 25 ? "#63b4b9" : "#ffca85";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(985, 260, 170 + i * 4, 356, i * 0.015, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffcc85";
    ctx.font = "bold 29px Arial";
    ctx.fillText("H E L I O S    /    L E C T U R E S", 76, 96);
    ctx.fillStyle = "#f5f5e9";
    ctx.font = "100px Georgia";
    ctx.fillText("Designing the", 72, 255);
    ctx.font = "italic 110px Georgia";
    ctx.fillText("Invisible", 72, 372);
    ctx.font = "34px Arial";
    ctx.fillText("Prof. Amara Okafor", 76, 487);
  });
}

function buildCurvedRect(width: number, height: number, curvature: number, zOffset = 0, segments = 28): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segments, 1);
  if (curvature > 0.005) {
    const pos = geo.attributes.position;
    const halfW = width / 2;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const t = halfW > 0 ? x / halfW : 0;
      pos.setZ(i, zOffset + curvature * (t * t));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  } else if (zOffset !== 0) {
    geo.translate(0, 0, zOffset);
  }
  return geo;
}

function buildCurvedRail(width: number, thickness: number, depth: number, yPos: number, curvature: number, segments = 28): THREE.BufferGeometry {
  if (curvature <= 0.005) {
    return new THREE.BoxGeometry(width, thickness, depth).translate(0, yPos, 0.035);
  }
  const curvePoints: THREE.Vector3[] = [];
  const halfW = width / 2;
  for (let i = 0; i <= segments; i += 1) {
    const t = (i / segments) * 2 - 1;
    curvePoints.push(new THREE.Vector3(t * halfW, yPos, 0.035 + curvature * (t * t)));
  }
  const curve = new THREE.CatmullRomCurve3(curvePoints);
  const tube = new THREE.TubeGeometry(curve, segments, Math.max(thickness, depth) * 0.52, 6, false);
  return tube;
}

export function ScreenPanel({
  screen,
  titleCard,
  projection,
  lighting = "screening",
  trailerId,
  trailerOpen = false,
  trailerMuted = false,
  technicalView = false,
}: {
  screen: ScreenSpec;
  titleCard?: TitleCard;
  projection?: string;
  lighting?: "open" | "preshow" | "screening" | "inspection" | "emergency";
  trailerId?: string | null;
  trailerOpen?: boolean;
  trailerMuted?: boolean;
  technicalView?: boolean;
}) {
  const quaternion = useMemo(() => {
    const normal = new THREE.Vector3(screen.normal[0], screen.normal[1], screen.normal[2]);
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
    // Keep the top edge upright even on a tilted, south-facing scoreboard.
    const basis = new THREE.Matrix4().lookAt(normal, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromRotationMatrix(basis);
  }, [screen.normal]);

  const isSideWing = screen.id.startsWith("screenx-");
  const frontEdgeU = screen.id === "screenx-left" ? 1.0 : 0.0;

  const material = useMemo(() => {
    if (isSideWing) {
      return new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uTint: { value: new THREE.Color(TINTS[screen.kind]) },
          uKind: { value: 3.0 },
          uPower: { value: 1.0 },
          uFrontEdge: { value: frontEdgeU },
          uTrailerActive: { value: 0.0 },
        },
        side: THREE.FrontSide,
        toneMapped: false,
      });
    }
    if (titleCard) return new THREE.MeshBasicMaterial({ map: titleSurface(titleCard), toneMapped: false });
    if (projection || screen.kind === "projection") {
      return new THREE.MeshBasicMaterial({ map: projectionSurface(), color: "#ffffff", side: THREE.DoubleSide, toneMapped: false });
    }
    return new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uTint: { value: new THREE.Color(TINTS[screen.kind]) },
          uKind: { value: KIND_INDEX[screen.kind] },
          uPower: { value: 1.0 },
          uFrontEdge: { value: 0.5 },
          uTrailerActive: { value: 0.0 },
        },
        side: THREE.DoubleSide,
        toneMapped: false,
      });
  }, [frontEdgeU, isSideWing, projection, screen.kind, titleCard]);

  const { gl, invalidate } = useThree();
  useEffect(() => {
    if (!projection || !(material instanceof THREE.MeshBasicMaterial)) return;
    const fallback = material.map;
    let active = true;
    let createdTexture: THREE.Texture | null = null;
    gl.domElement.dataset.projectionReady = "loading";
    loadProjectionImage(projection)
      .then((image) => {
        if (!active) return;
        const texture = new THREE.Texture(image);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        const crop = (screen.width / screen.height) * (image.height / image.width);
        texture.repeat.set(Math.min(1, crop), Math.min(1, 1 / crop));
        texture.offset.set((1 - texture.repeat.x) / 2, (1 - texture.repeat.y) / 2);
        if (projection === "/programme.png") {
          texture.repeat.multiplyScalar(0.496);
          texture.offset.multiplyScalar(0.496).addScalar(0.002);
        }
        texture.needsUpdate = true;
        createdTexture = texture;
        material.map = texture;
        material.needsUpdate = true;
        gl.domElement.dataset.projectionReady = "true";
        invalidate();
      })
      .catch(() => {
        if (!active) return;
        gl.domElement.dataset.projectionReady = "error";
        console.warn("Projection unavailable. Using the house screen.");
      });
    return () => {
      active = false;
      material.map = fallback;
      material.needsUpdate = true;
      createdTexture?.dispose();
    };
  }, [gl, invalidate, material, projection, screen.width, screen.height]);

  const power = lighting === "screening" ? 1.25 : lighting === "preshow" ? 0.82 : lighting === "inspection" ? 0.96 : lighting === "emergency" ? 0.2 : 0.84;

  useEffect(() => () => {
    if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose();
    material.dispose();
  }, [material]);

  const curvature = isSideWing ? 0 : (screen.curvature ?? 0);
  const curvedSurfaceGeo = useMemo(
    () => buildCurvedRect(screen.width, screen.height, curvature, 0.045),
    [screen.width, screen.height, curvature],
  );
  const curvedBackingGeo = useMemo(
    () => (isSideWing ? null : buildCurvedRect(screen.width + 0.55, screen.height + 0.55, curvature, -0.02)),
    [screen.width, screen.height, curvature, isSideWing],
  );
  const curvedRails = useMemo(
    () =>
      isSideWing
        ? []
        : [
            buildCurvedRail(screen.width + 0.55, 0.16, 0.13, screen.height / 2 + 0.08, curvature),
            buildCurvedRail(screen.width + 0.55, 0.16, 0.13, -screen.height / 2 - 0.08, curvature),
          ],
    [screen.width, screen.height, curvature, isSideWing],
  );
  useEffect(() => () => {
    curvedSurfaceGeo.dispose();
    curvedBackingGeo?.dispose();
    curvedRails.forEach((g) => g.dispose());
  }, [curvedSurfaceGeo, curvedBackingGeo, curvedRails]);

  useEffect(() => {
    if (!isSideWing && !(material instanceof THREE.ShaderMaterial)) {
      material.transparent = technicalView;
      material.opacity = technicalView ? 0.34 : 1;
      material.needsUpdate = true;
    }
    invalidate();
  }, [invalidate, isSideWing, material, power, lighting, trailerOpen, trailerId, technicalView]);

  useFrame((state) => {
    if (material instanceof THREE.ShaderMaterial) {
      material.uniforms.uTime.value = state.clock.elapsedTime;
      material.uniforms.uPower.value = power;
      if (material.uniforms.uTrailerActive) {
        material.uniforms.uTrailerActive.value = trailerOpen && trailerId ? 1.0 : 0.0;
      }
      if (screen.kind === "led" || (trailerOpen && Boolean(trailerId))) {
        state.invalidate();
      }
    } else {
      const projectionPower = lighting === "emergency" ? 0.3 : lighting === "screening" ? 0.96 : lighting === "preshow" ? 0.84 : lighting === "inspection" ? 1 : 0.9;
      material.color.setScalar(projectionPower);
    }
  });

  if (isSideWing) {
    return (
      <group position={screen.center} quaternion={quaternion}>
        {/* Flush architectural perimeter rails for ScreenX wing canvas inside the side walls */}
        {[
          [0, screen.height / 2 + 0.04, screen.width, 0.08],
          [0, -screen.height / 2 - 0.04, screen.width, 0.08],
        ].map(([x, y, width, height], index) => (
          <mesh key={index} position={[x, y, 0.015]}>
            <boxGeometry args={[width, height, 0.05]} />
            <meshStandardMaterial color="#181f24" roughness={0.62} metalness={0.38} />
          </mesh>
        ))}
        <mesh position={[0, 0, 0.018]}>
          <planeGeometry args={[screen.width, screen.height]} />
          <primitive object={material} attach="material" />
        </mesh>
      </group>
    );
  }

  return (
    <group position={screen.center} quaternion={quaternion}>
      {curvature <= 0.005 ? (
        !technicalView && (
          <>
            <mesh position={[0, 0, -0.18]}>
              <boxGeometry args={[screen.width + 0.72, screen.height + 0.72, 0.38]} />
              <meshStandardMaterial color="#0b1114" roughness={0.62} metalness={0.42} />
            </mesh>
            <mesh position={[0, 0, -0.395]}>
              <boxGeometry args={[screen.width + 0.34, screen.height + 0.34, 0.08]} />
              <meshStandardMaterial color="#1a2226" roughness={0.78} />
            </mesh>
          </>
        )
      ) : (
        !technicalView &&
        curvedBackingGeo && (
          <mesh geometry={curvedBackingGeo}>
            <meshStandardMaterial color="#070a0d" roughness={0.88} metalness={0.12} side={THREE.DoubleSide} />
          </mesh>
        )
      )}
      {curvedRails.map((railGeo, index) => (
        <mesh key={`rail-${index}`} geometry={railGeo}>
          <meshStandardMaterial color="#12171b" roughness={0.68} metalness={0.34} />
        </mesh>
      ))}
      {[-1, 1].map((side) => {
        const x = side * (screen.width / 2 + 0.09);
        const sideZ = 0.035 + curvature;
        return (
          <mesh key={`side-rail-${side}`} position={[x, 0, sideZ]}>
            <boxGeometry args={[0.16, screen.height + 0.24, 0.14]} />
            <meshStandardMaterial color="#12171b" roughness={0.68} metalness={0.34} />
          </mesh>
        );
      })}
      <mesh geometry={curvedSurfaceGeo}>
        <primitive object={material} attach="material" />
      </mesh>
      {trailerOpen && trailerId && (
        <Html
          transform
          position={[0, 0, 0.055]}
          distanceFactor={(screen.width * 400) / 960}
          zIndexRange={[3, 0]}
          style={{
            width: "960px",
            height: `${Math.round(960 * (screen.height / screen.width))}px`,
            background: "#000000",
            overflow: "hidden",
            pointerEvents: "auto",
          }}
        >
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${trailerId}?rel=0&autoplay=1&mute=${trailerMuted ? 1 : 0}`}
            title="3D Screen Trailer"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0, display: "block" }}
          />
        </Html>
      )}
    </group>
  );
}
