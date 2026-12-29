import { HeroCamera } from "./HeroCamera";
import { useMemo } from "react";

import type { PriceCategory, Seat, VenueConfig } from "../lib/types";
import type { CinemaCameraPreset } from "../venue-engine/camera";
import { Architecture } from "./Architecture";
import { CameraRig } from "./CameraRig";
import { CinemaSkyline } from "./Marquee";
import { Markers } from "./Markers";
import { SceneEnvironment } from "./SceneEnvironment";
import { SeatInstances } from "./SeatInstances";
import type { SeatModelKind } from "./seatGeometry";
import { SightBeam } from "./SightBeam";
import { defaultLightingForVenue, type SceneLighting } from "./lighting";

const NO_SELECTION: number[] = [];

export interface VenueSceneProps {
  config: VenueConfig;
  seats: Seat[];
  priceCategories: PriceCategory[];
  mode?: "explore" | "showcase" | "hero";
  selectedIds?: number[];
  hoveredId?: number | null;
  previewSeat?: Seat | null;
  onHover?: (seatId: number | null) => void;
  onSelect?: (seatId: number) => void;
  autoRotate?: boolean;
  lighting?: SceneLighting;
  cameraView?: "interior" | "exterior";
  cameraPreset?: CinemaCameraPreset;
  technicalView?: boolean;
  cinemaFormat?: string;
  seatStyleOverride?: SeatModelKind | null;
  eventSlug?: string;
  category?: string;
  resetToken?: number;
  trailerId?: string | null;
  trailerOpen?: boolean;
  trailerMuted?: boolean;
}

export function VenueScene({
  config,
  seats,
  priceCategories,
  mode = "explore",
  selectedIds = NO_SELECTION,
  hoveredId = null,
  previewSeat = null,
  onHover,
  onSelect,
  autoRotate = false,
  lighting,
  cameraView = "interior",
  cameraPreset = "overview",
  technicalView = false,
  cinemaFormat = "standard",
  seatStyleOverride = null,
  eventSlug,
  category,
  resetToken = 0,
  trailerId,
  trailerOpen = false,
  trailerMuted = false,
}: VenueSceneProps) {
  const effectiveLighting = lighting ?? defaultLightingForVenue(config.type);
  const span = Math.max(config.enclosure.half_width, config.enclosure.half_depth);
  const shadows = span <= 80 && seats.length < 5000;
  const isExteriorAllowed = cameraView === "exterior" && config.type !== "cinema";
  const interactive = mode !== "showcase" && previewSeat === null && !isExteriorAllowed;

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedSeats = useMemo(() => seats.filter((seat) => selectedSet.has(seat.id)), [seats, selectedSet]);
  const hoveredSeat = useMemo(
    () => (hoveredId !== null ? (seats.find((seat) => seat.id === hoveredId) ?? null) : null),
    [seats, hoveredId],
  );
  const beamSeat = interactive && (config.type !== "cinema" || technicalView) ? (selectedSeats[selectedSeats.length - 1] ?? null) : null;

  return (
    <>
      <SceneEnvironment
        config={config}
        shadows={shadows}
        lighting={effectiveLighting}
        category={category}
        seated={previewSeat !== null}
        animateCue={mode === "explore"}
      />
      {isExteriorAllowed && <CinemaSkyline />}
      <Architecture
        eventSlug={eventSlug}
        config={config}
        castShadows={shadows}
        lighting={effectiveLighting}
        trailerId={trailerId}
        trailerOpen={trailerOpen}
        trailerMuted={trailerMuted}
        technicalView={technicalView}
        cinemaFormat={cinemaFormat}
      />
      <SeatInstances
        seats={seats}
        priceCategories={priceCategories}
        venueType={config.type}
        fabricPalette={config.type==="cinema"&&category==="practice"}
        selectedIds={selectedIds}
        hoveredId={hoveredId}
        interactive={interactive}
        seatStyleOverride={seatStyleOverride}
        onHover={onHover}
        onSelect={onSelect}
      />
      {interactive && <Markers seats={selectedSeats} hoveredSeat={hoveredSeat} />}
      {beamSeat && <SightBeam seat={beamSeat} config={config} />}
      {mode==="hero"? <HeroCamera seat={previewSeat} config={config}/> : <CameraRig
        config={config}
        previewSeat={previewSeat}
        autoRotate={autoRotate}
        exteriorView={isExteriorAllowed}
        cameraPreset={cameraPreset}
        resetToken={resetToken}
      />}
    </>
  );
}
