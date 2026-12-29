import { useEffect, useMemo } from "react";
import * as THREE from "three";

export function paintedSurface(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) paint(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function useSurface(make: () => THREE.Texture) {
  const map = useMemo(() => make(), [make]);
  useEffect(() => () => map.dispose(), [map]);
  return map;
}

export function softLight() {
  return paintedSurface(128, 128, ctx => {
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [i, alpha] of [1, 0.42, 0.18, 0.07, 0.02, 0].entries()) {
      glow.addColorStop(i / 5, "rgba(255,255,255," + alpha + ")");
    }
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
  });
}

export function textile() {
  const texture = paintedSurface(256, 256, ctx => {
    const pixels = ctx.createImageData(256, 256);
    let seed = 347;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const light = 160 + seed % 90;
      pixels.data.set([light, light, light, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
