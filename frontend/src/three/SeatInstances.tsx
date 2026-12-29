import { loadAuthoredSeat } from "./authoredSeats";
import { fittedModels } from "./seatFit";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { seatInstanceColor } from "../lib/colors";
import type { PriceCategory, Seat, VenueType } from "../lib/types";
import { paintedSurface, softLight, useSurface } from "./surfaces";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { backPlate, stadiumSeatGeometry, buildSeatModelGeometries, seatModelKind, type SeatModelKind } from "./seatGeometry";

interface SeatInstancesProps {
  seats: Seat[];
  priceCategories: PriceCategory[];
  venueType: VenueType;
  fabricPalette?: boolean;
  selectedIds: number[];
  hoveredId: number | null;
  interactive: boolean;
  seatStyleOverride?: SeatModelKind | null;
  onHover?: (seatId: number | null) => void;
  onSelect?: (seatId: number) => void;
}

interface SeatBatch {
  kind: SeatModelKind;
  seats: Seat[];
}

function createFabricTexture(): THREE.DataTexture {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const thread = (x + y) % 4 === 0 ? 10 : (x - y + size) % 5 === 0 ? -6 : 0;
      const value = Math.max(0, Math.min(255, 238 + thread));
      pixels[index] = value;
      pixels[index + 1] = value;
      pixels[index + 2] = value;
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 2.5);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function createLeatherTexture(): THREE.DataTexture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const grain = ((x * 17 + y * 31 + x * y * 3) % 13) - 6;
      const value = Math.max(0, Math.min(255, 238 + grain));
      pixels[index] = value;
      pixels[index + 1] = value;
      pixels[index + 2] = value;
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.8, 1.8);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function setMatrices(mesh: THREE.InstancedMesh | null, seats: Seat[]): void {
  if (!mesh) return;
  const dummy = new THREE.Object3D();
  seats.forEach((seat, index) => {
    dummy.position.set(seat.x, seat.y, seat.z);
    dummy.rotation.set(0, seat.rotY, 0);
    dummy.scale.set((seat as Seat & { renderWidth?: number }).renderWidth ?? 1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.count = seats.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function ContactShadows({ seats }: { seats: Seat[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const map = useSurface(softLight);
  const plane = useMemo(() => new THREE.PlaneGeometry(1.12, 0.92).rotateX(-Math.PI / 2).translate(0, 0.005, 0), []);
  useEffect(() => () => plane.dispose(), [plane]);
  useLayoutEffect(() => setMatrices(mesh.current, seats), [seats]);
  return <instancedMesh ref={mesh} args={[plane, undefined, seats.length]} raycast={() => null}>
    <meshBasicMaterial map={map} color="#000000" transparent opacity={0.92} depthWrite={false} />
  </instancedMesh>;
}

// One small text atlas and one mesh for all cinema plate numbers.
function SeatNumbers({ batches }: { batches: SeatBatch[] }) {
  const { geometry, atlas } = useMemo(() => {
    const seats = batches.filter(b => b.kind !== "accessible").flatMap(batch => batch.seats.map(seat => ({seat, kind: batch.kind})));
    const cols = Math.ceil(Math.sqrt(seats.length / 2));
    const rows = Math.ceil(seats.length / cols);
    const atlas = paintedSurface(cols * 128, rows * 64, ctx => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 35px Arial";
      seats.forEach(({ seat }, i) => {
        const x = (i % cols) * 128, y = Math.floor(i / cols) * 64;
        ctx.beginPath();
        ctx.roundRect(x + 5, y + 6, 118, 52, 14);
        ctx.fillStyle = "#17131a";
        ctx.fill();
        ctx.strokeStyle = "#b99365";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#ffe1a4";
        ctx.fillText(seat.rowLabel + "·" + seat.number, x + 64, y + 34, 105);
      });
    });
    const parts = seats.map(({ seat, kind }, i) => {
      const plate = backPlate(kind).rotateY(seat.rotY).translate(seat.x, seat.y, seat.z);
      const uv = plate.attributes.uv;
      for (let j = 0; j < uv.count; j++) {
        uv.setXY(j, (i % cols + uv.getX(j)) / cols, 1 - (Math.floor(i / cols) + 1 - uv.getY(j)) / rows);
      }
      return plate;
    });
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    return { geometry, atlas };
  }, [batches]);
  useEffect(() => () => { geometry.dispose(); atlas.dispose(); }, [geometry, atlas]);
  return <mesh geometry={geometry} raycast={() => null}>
    <meshBasicMaterial map={atlas} transparent depthWrite={false} toneMapped={false} opacity={0.88} />
  </mesh>;
}

function SeatBatchInstances({
  batch,
  moulded,
  lowDetail,
  fabricPalette,
  categoryColors,
  selectedIds,
  hoveredId,
  interactive,
  fabricTexture,
  leatherTexture,
  onHover,
  onSelect,
}: {
  batch: SeatBatch;
  moulded: boolean;
  lowDetail: boolean;
  fabricPalette?: boolean;
  categoryColors: Record<string, string>;
  selectedIds: number[];
  hoveredId: number | null;
  interactive: boolean;
  fabricTexture: THREE.DataTexture;
  leatherTexture: THREE.DataTexture;
  onHover?: (seatId: number | null) => void;
  onSelect?: (seatId: number) => void;
}) {
  const {gl} = useThree();
  const [authored,setAuthored]=useState<Awaited<ReturnType<typeof loadAuthoredSeat>>|null>(null);
  useEffect(()=>{
    if(moulded)return;
    const context=gl.getContext();
    const info=context.getExtension("WEBGL_debug_renderer_info");
    const software=info&&/swiftshader|llvmpipe|software/i.test(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
    const lod=lowDetail||software||navigator.hardwareConcurrency<6||window.innerWidth<800 ? 1 : 0;
    let active=true;
    loadAuthoredSeat(batch.kind,lod).then(parts=>{if(active)setAuthored(parts)}).catch(()=>{/* procedural fallback */});
    return ()=>{active=false};
  },[gl,batch.kind,lowDetail,moulded]);
  const geometry = useMemo(() => {
    if (!moulded && authored?.upholstery && authored.hardware) return {...authored, upholstery:authored.upholstery, hardware:authored.hardware};
    if (!moulded) return buildSeatModelGeometries(batch.kind, lowDetail);
    return {
      upholstery: stadiumSeatGeometry(),
      hardware: new THREE.CylinderGeometry(0.066, 0.095, 0.45, 4, 1, true).translate(0, 0.225, -0.02),
      shell: null,
      cupholders: null,
    };
  }, [batch.kind, lowDetail, moulded, authored]);
  const fabricRef = useRef<THREE.InstancedMesh>(null);
  const shellRef = useRef<THREE.InstancedMesh>(null);
  const hardwareRef = useRef<THREE.InstancedMesh>(null);
  const cupRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  const idToIndex = useMemo(() => new Map(batch.seats.map((seat, index) => [seat.id, index])), [batch.seats]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const previousPaint = useRef<{ seats: Seat[]; categoryColors: Record<string, string>; selectedIds: number[]; hoveredId: number | null } | null>(null);

  useLayoutEffect(() => {
    previousPaint.current=null;
    if (authored && !moulded) gl.domElement.dataset.seatSource="blender-glb";
    setMatrices(fabricRef.current, batch.seats);
    setMatrices(shellRef.current, batch.seats);
    setMatrices(hardwareRef.current, batch.seats);
    setMatrices(cupRef.current, batch.seats);
    invalidate();
  }, [batch.seats, geometry, invalidate, authored, gl, moulded]);

  useLayoutEffect(() => {
    const mesh = fabricRef.current;
    if (!mesh) return;
    const previous = previousPaint.current;
    const fullRefresh = !previous || previous.seats !== batch.seats || previous.categoryColors !== categoryColors;
    const affected = new Set<number>();
    if (fullRefresh) {
      for (let index = 0; index < batch.seats.length; index += 1) affected.add(index);
    } else {
      for (const id of previous.selectedIds) affected.add(idToIndex.get(id) ?? -1);
      for (const id of selectedIds) affected.add(idToIndex.get(id) ?? -1);
      if (previous.hoveredId !== null) affected.add(idToIndex.get(previous.hoveredId) ?? -1);
      if (hoveredId !== null) affected.add(idToIndex.get(hoveredId) ?? -1);
      affected.delete(-1);
    }
    const color = new THREE.Color();
    for (const index of affected) {
      const seat = batch.seats[index];
      const availableFabric = fabricPalette && seat.status === "available" && !selectedSet.has(seat.id) && hoveredId !== seat.id;
      color.set(availableFabric ? categoryColors[seat.priceKey] ?? "#923947" : seatInstanceColor(seat.status, categoryColors[seat.priceKey], selectedSet.has(seat.id), hoveredId === seat.id));
      mesh.setColorAt(index, color);
      // Carry the tier and availability round the back of the chair, where the overview camera sees it.
      shellRef.current?.setColorAt(index, color.multiplyScalar(0.56));
    }
    if (affected.size > 0 && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (affected.size && shellRef.current?.instanceColor) shellRef.current.instanceColor.needsUpdate = true;
    if (affected.size > 0) invalidate();
    previousPaint.current = { seats: batch.seats, categoryColors, selectedIds, hoveredId };
  }, [batch.seats, geometry, categoryColors, fabricPalette, hoveredId, idToIndex, invalidate, selectedIds, selectedSet]);

  useEffect(() => () => {
    if (authored && !moulded) return;
    geometry.upholstery.dispose();
    geometry.shell?.dispose();
    geometry.hardware.dispose();
    geometry.cupholders?.dispose();
  }, [geometry, authored, moulded]);

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!interactive || typeof event.instanceId !== "number") return;
    event.stopPropagation();
    onHover?.(batch.seats[event.instanceId]?.id ?? null);
  };
  const onPointerOut = () => {
    if (interactive) onHover?.(null);
  };
  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (!interactive || typeof event.instanceId !== "number" || event.delta > 6) return;
    event.stopPropagation();
    const seat = batch.seats[event.instanceId];
    if (seat) onSelect?.(seat.id);
  };
  const leather = batch.kind === "vip";
  const shellColor = "#dedbea";
  const disableRaycast = () => null;
  const fabricRaycast = interactive ? THREE.InstancedMesh.prototype.raycast : disableRaycast;

  return (
    <group>
      <instancedMesh
        ref={fabricRef}
        args={[geometry.upholstery, undefined, batch.seats.length]}
        frustumCulled
        raycast={fabricRaycast}
        onPointerMove={onPointerMove}
        onPointerOut={onPointerOut}
        onClick={onClick}
      >
        {moulded ? <meshLambertMaterial side={THREE.DoubleSide} /> : <meshStandardMaterial
          color="#ffffff"
          map={leather ? leatherTexture : fabricTexture}
          bumpMap={leather ? leatherTexture : fabricTexture}
          bumpScale={leather ? 0.006 : 0.008}
          roughness={leather ? 0.62 : batch.kind === "theatre" ? 0.89 : 0.94}
          metalness={0.015}
          emissive="#171421"
          emissiveIntensity={0.14}
        />}
      </instancedMesh>
      {geometry.shell && <instancedMesh ref={shellRef} args={[geometry.shell, undefined, batch.seats.length]} frustumCulled raycast={fabricRaycast}
        onClick={onClick} onPointerMove={onPointerMove} onPointerOut={onPointerOut}>
        <meshStandardMaterial color={shellColor} roughness={0.54} metalness={0.08} />
      </instancedMesh>}
      <instancedMesh ref={hardwareRef} args={[geometry.hardware, undefined, batch.seats.length]} frustumCulled raycast={disableRaycast}>
        <meshStandardMaterial color="#464958" roughness={0.66} metalness={0.42} />
      </instancedMesh>
      {geometry.cupholders && <instancedMesh ref={cupRef} args={[geometry.cupholders, undefined, batch.seats.length]} frustumCulled raycast={disableRaycast}>
        <meshStandardMaterial color="#101618" roughness={0.42} metalness={0.22} />
      </instancedMesh>}
    </group>
  );
}

export function SeatInstances({ seats, priceCategories, fabricPalette, venueType, selectedIds, hoveredId, interactive, seatStyleOverride = null, onHover, onSelect }: SeatInstancesProps) {
  const lowDetail = seats.length >= 1000;
  const gl = useThree(state => state.gl);
  const softwareArena = useMemo(() => {
    if (seats.length < 5000) return false;
    const ctx = gl.getContext();
    const info = ctx.getExtension("WEBGL_debug_renderer_info");
    return Boolean(info && /swiftshader|llvmpipe|software/i.test(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  }, [gl, seats.length]);
  const categoryColors = useMemo(() => {
    const map: Record<string, string> = {};
    for (const category of priceCategories) map[category.key] = category.color;
    return map;
  }, [priceCategories]);
  const batches = useMemo(() => {
    const grouped = new Map<SeatModelKind, Seat[]>();
    const { kinds, widths } = fittedModels(seats, seat => {
      const base = seatModelKind(seat, venueType);
      const kind = seatStyleOverride && base !== "accessible" ? seatStyleOverride : base;
      return kind;
    }, lowDetail, venueType === "stadium");
    for (const [index, original] of seats.entries()) {
      const seat = widths[index] === 1 ? original : { ...original, renderWidth: widths[index] };
      const kind = kinds[index];
      const existing = grouped.get(kind);
      if (existing) existing.push(seat);
      else grouped.set(kind, [seat]);
    }
    return Array.from(grouped, ([kind, groupedSeats]) => ({ kind, seats: groupedSeats }));
  }, [seats, venueType, seatStyleOverride, lowDetail]);
  const fabricTexture = useMemo(() => createFabricTexture(), []);
  const leatherTexture = useMemo(() => createLeatherTexture(), []);
  useEffect(() => () => fabricTexture.dispose(), [fabricTexture]);
  useEffect(() => () => leatherTexture.dispose(), [leatherTexture]);

  return (
    <>
      {!lowDetail && <ContactShadows seats={seats} />}
      {venueType === "cinema" && !lowDetail && batches.some(b => b.kind !== "accessible") && <SeatNumbers batches={batches} />}
      {batches.map((batch) => (
        <SeatBatchInstances
          key={batch.kind}
          batch={batch}
          moulded={(softwareArena && batch.kind !== "accessible") || (venueType === "stadium" && batch.kind === "concert" && lowDetail)}
          lowDetail={lowDetail}
          fabricPalette={fabricPalette}
          categoryColors={categoryColors}
          selectedIds={selectedIds}
          hoveredId={hoveredId}
          interactive={interactive}
          fabricTexture={fabricTexture}
          leatherTexture={leatherTexture}
          onHover={onHover}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}
