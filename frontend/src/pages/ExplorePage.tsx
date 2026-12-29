import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AuthDialog } from "../components/AuthDialog";
import { CinemaDock, type CinemaFormat } from "../components/CinemaDock";
import {
  ControlsLegendPopover,
  IconBack,
  IconClose,
  IconHelp,
  SeatIndexPanel,
  SeatPlate,
  SelectionTray,
  ViewFinder,
} from "../components/ExplorePanels";
import { ErrorState } from "../components/StateViews";
import { VenueLoader } from "../components/VenueLoader";
import { useEventInventory } from "../hooks/useInventory";
import { ApiError, api, createIdempotencyKey } from "../lib/api";
import { formatEventDate, formatNumber } from "../lib/format";
import { findPreviewSlot } from "../lib/screeningPreview";
import { saveHold } from "../lib/hold";
import type { EventDetail, Seat } from "../lib/types";
import { useAuthStore } from "../store/auth";
import { MAX_SELECTED_SEATS, useExploreStore } from "../store/explore";
import { VenueCanvas } from "../three/VenueCanvas";
import { VenueScene } from "../three/VenueScene";
import { defaultLightingForVenue, SCENE_LIGHTING_LABELS, type SceneLighting } from "../three/lighting";
import type { CinemaCameraPreset } from "../venue-engine/camera";
import { CINEMA_FORMAT_ORDER, applyCinemaFormat } from "../venue-engine/cinemaFormats";
import { computeSeatScore } from "../venue-engine/sightlines";

const CAMERA_PRESET_LABELS: { key: CinemaCameraPreset; label: string; title: string }[] = [
  { key: "overview", label: "Overview", title: "House overview from rear gallery" },
  { key: "rear", label: "Rear", title: "Rear wall projection gallery perspective" },
  { key: "front", label: "Front", title: "Front apron looking back across all tiered rows" },
  { key: "technical", label: "Technical", title: "Inspect speaker array, Atmos pods & projector throw cone" },
];

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const HOLD_REASON = "Sign in to hold your seats for 8 minutes. No card details are needed in this demo.";

export function ExplorePage() {
  const { slug = "" } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialFormat = searchParams.get("format");
  const validFormat: CinemaFormat =
    initialFormat && (CINEMA_FORMAT_ORDER as readonly string[]).includes(initialFormat)
      ? (initialFormat as CinemaFormat)
      : "standard";
  const requestedLanguage = searchParams.get("language");
  const requestedTime = searchParams.get("time");

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);
  const [indexOpen, setIndexOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [lightingOverride, setLightingOverride] = useState<SceneLighting | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CinemaCameraPreset>("overview");
  const [viewReset, setViewReset] = useState(0);
  const [cueDimming, setCueDimming] = useState(false);
  const [cinemaFormat, setCinemaFormat] = useState<CinemaFormat>(validFormat);
  const previewSlot = findPreviewSlot(event?.layout, initialFormat, requestedLanguage, requestedTime);
  const showTime = previewSlot?.time ?? null;
  const showLanguage = previewSlot?.language ?? null;
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const pendingHold = useRef(false);
  const loadedSlug = useRef("");
  const exploreRootRef = useRef<HTMLDivElement>(null);
  const controlsWrapRef = useRef<HTMLDivElement>(null);
  const holdIdempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (loadedSlug.current !== slug) {
      loadedSlug.current = slug;
      setEvent(null);
      setEventError(null);
      setIndexOpen(false);
      setHelpOpen(false);
      setLightingOverride(null);
      setCameraPreset("overview");
      setViewReset(0);
      holdIdempotencyRef.current = null;
    }
    api
      .getEvent(slug, useAuthStore.getState().token)
      .then((data) => {
        if (!cancelled) setEvent(data);
      })
      .catch((error) => {
        if (!cancelled) setEventError(error instanceof ApiError ? error.message : "Could not load this event.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const eventId = event?.id ?? null;
  const { reload } = useEventInventory(eventId, { live: true });

  const inventory = useExploreStore((state) => state.inventory);
  const displayConfig = useMemo(() => {
    if (!inventory) return undefined;
    return applyCinemaFormat(inventory.config, cinemaFormat);
  }, [inventory, cinemaFormat]);
  const invStatus = useExploreStore((state) => state.status);
  const invError = useExploreStore((state) => state.error);
  const hasInventory = invStatus === "ready" && inventory !== null;

  useEffect(() => {
    if (!hasInventory) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    setCueDimming(true);
    const timer = window.setTimeout(() => setCueDimming(false), 1250);
    return () => window.clearTimeout(timer);
  }, [hasInventory, slug]);
  const selectedIds = useExploreStore((state) => state.selectedIds);
  const hoveredId = useExploreStore((state) => state.hoveredId);
  const previewSeatId = useExploreStore((state) => state.previewSeatId);
  const notice = useExploreStore((state) => state.notice);
  const compare = useExploreStore((state) => state.compare);
  const setHovered = useExploreStore((state) => state.setHovered);
  const previewSeat = useExploreStore((state) => state.previewSeat);
  const toggleSeat = useExploreStore((state) => state.toggleSeat);
  const removeSelected = useExploreStore((state) => state.removeSelected);
  const clearSelection = useExploreStore((state) => state.clearSelection);
  const toggleCompare = useExploreStore((state) => state.toggleCompare);
  const setNotice = useExploreStore((state) => state.setNotice);

  const hoveredSeat = hoveredId !== null && inventory ? (inventory.seatsById.get(hoveredId) ?? null) : null;
  const previewSeatObj = previewSeatId !== null && inventory ? (inventory.seatsById.get(previewSeatId) ?? null) : null;
  const selectedSeats = useMemo(() => {
    if (!inventory) return [] as Seat[];
    return selectedIds.map((id) => inventory.seatsById.get(id)).filter((seat): seat is Seat => Boolean(seat));
  }, [inventory, selectedIds]);
  const compareIds = compare.eventId === eventId ? compare.seatIds : [];
  const categoryByKey = useMemo(
    () => new Map((inventory?.priceCategories ?? []).map((category) => [category.key, category])),
    [inventory],
  );
  const bestSeat = useMemo(() => {
    if (!inventory) return null;
    let best: Seat | null = null;
    let bestScore = -1;
    for (const s of inventory.seats) {
      if (s.status !== "available" || !s.sightline) continue;
      const score = computeSeatScore(s.sightline);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }, [inventory]);
  const reclinerEligible = useMemo(() => {
    if (!inventory || inventory.config.type !== "cinema") return false;
    if (cinemaFormat !== "recliner" && cinemaFormat !== "boutique") return false;
    return inventory.config.levels.every((lvl) =>
      lvl.sections.filter((s) => !s.disabled).every((s) => (s.seat_pitch ?? 0.64) >= 0.76),
    );
  }, [inventory, cinemaFormat]);
  const seatStyleOverride = reclinerEligible ? (cinemaFormat === "boutique" ? "vip" : "recliner") : null;
  const rawTrailerId = event?.layout?.trailer_youtube_id;
  const trailerId = typeof rawTrailerId === "string" && YOUTUBE_ID_RE.test(rawTrailerId) ? rawTrailerId : null;

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = exploreRootRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    holdIdempotencyRef.current = null;
  }, [eventId, selectedIds]);

  useEffect(() => {
    document.title = event ? `${event.title} · 3D seat map · SeatVerse 3D` : "SeatVerse 3D";
  }, [event]);

  useEffect(() => {
    document.body.style.cursor = hoveredSeat && hoveredSeat.status === "available" && !previewSeatObj ? "pointer" : "";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hoveredSeat, previewSeatObj]);

  useEffect(() => {
    if (!helpOpen) return;
    const onPointerDown = (pointerEvent: PointerEvent) => {
      if (!controlsWrapRef.current?.contains(pointerEvent.target as Node)) {
        setHelpOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [helpOpen]);

  useEffect(() => {
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape" || authOpen) return;
      if (trailerOpen) setTrailerOpen(false);
      else if (helpOpen) setHelpOpen(false);
      else if (previewSeatId !== null) previewSeat(null);
      else if (indexOpen) setIndexOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [trailerOpen, helpOpen, previewSeatId, previewSeat, indexOpen, authOpen]);

  const doHold = async () => {
    if (!event || holding) return;
    const state = useExploreStore.getState();
    const ids = state.selectedIds;
    if (ids.length === 0 || !state.inventory) return;
    const authState = useAuthStore.getState();
    const activeUser = authState.user ?? (authState.hydrated ? null : await authState.hydrate());
    const currentToken = useAuthStore.getState().token;
    if (!activeUser && !currentToken) {
      pendingHold.current = true;
      setAuthOpen(true);
      return;
    }
    const signature = `${event.id}:${[...ids].sort((a, b) => a - b).join(",")}`;
    if (!holdIdempotencyRef.current || holdIdempotencyRef.current.signature !== signature) {
      holdIdempotencyRef.current = { signature, key: createIdempotencyKey() };
    }
    const idempotencyKey = holdIdempotencyRef.current.key;

    setHolding(true);
    setLocalNotice(null);
    try {
      const batch = await api.reserve(event.id, ids, currentToken, idempotencyKey);
      holdIdempotencyRef.current = null;
      const latest = useExploreStore.getState();
      const heldSeats = ids
        .map((id) => latest.inventory?.seatsById.get(id))
        .filter((seat): seat is Seat => Boolean(seat));
      saveHold({
        eventId: event.id,
        eventSlug: event.slug,
        eventTitle: event.title,
        venueName: event.venue.name,
        startsAt: event.starts_at,
        expiresAt: batch.expires_at,
        currency: event.currency,
        showTime,
        showLanguage,
        cinemaFormat: latest.inventory?.config.type === "cinema" ? cinemaFormat : null,
        reservationIds: batch.reservations.map((reservation) => reservation.id),
        seats: heldSeats.map((seat) => ({
          seatId: seat.id,
          code: seat.code,
          sectionName: seat.sectionName,
          rowLabel: seat.rowLabel,
          number: seat.number,
          priceCents: seat.priceCents,
        })),
      });
      latest.applyStatusChanges(ids.map((id) => ({ seat_id: id, status: "reserved" as const })));
      navigate("/checkout");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        pendingHold.current = true;
        setAuthOpen(true);
      } else if (error instanceof ApiError && error.code === "seats_unavailable") {
        holdIdempotencyRef.current = null;
        const conflicts = Array.isArray(error.extra.seat_ids) ? (error.extra.seat_ids as number[]) : ids;
        useExploreStore.getState().applyStatusChanges(conflicts.map((id) => ({ seat_id: id, status: "reserved" as const })));
        reload();
        setLocalNotice("One or more seats were just taken by another customer. They were removed from your selection.");
      } else {
        setLocalNotice(error instanceof ApiError ? error.message : "Could not hold the seats. Try again.");
      }
    } finally {
      setHolding(false);
    }
  };

  const onAuthSuccess = () => {
    setAuthOpen(false);
    if (pendingHold.current) {
      pendingHold.current = false;
      window.setTimeout(() => {
        void doHold();
      }, 0);
    }
  };

  if (eventError) {
    return (
      <div className="sv-page sv-util-page">
        <ErrorState
          title="Event not available"
          message={eventError}
          action={
            <Link className="sv-btn sv-btn--ghost" to="/events">
              Browse events
            </Link>
          }
        />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="sv-explore sv-explore--pre">
        <VenueLoader
          title="Opening the venue"
          steps={[
            { label: "Reading the event", state: "active" },
            { label: "Placing seats on the plan", state: "todo" },
          ]}
        />
      </div>
    );
  }

  const lighting = lightingOverride ?? (cameraPreset === "technical" ? "inspection" : defaultLightingForVenue(inventory?.config.type));
  const seatWord = selectedSeats.length === 1 ? "seat" : "seats";

  return (
    <div
      ref={exploreRootRef}
      data-gel={event.category}
      className={`sv-explore${previewSeatObj ? " is-seated" : ""}${indexOpen && !previewSeatObj ? " has-index" : ""}${cueDimming ? " is-cue-dimming" : ""}`}
      onPointerDown={() => {
        if (cueDimming) setCueDimming(false);
      }}
    >
      {!hasInventory ? (
        <div className="sv-explore-loading">
          {invStatus === "error" ? (
            <ErrorState
              title="Seat map unavailable"
              message={invError ?? "Could not load the seat inventory."}
              action={
                <button type="button" className="sv-btn sv-btn--ghost" onClick={reload}>
                  Try again
                </button>
              }
            />
          ) : (
            <VenueLoader
              title={event.venue.name}
              subtitle={event.title}
              steps={[
                { label: "Reading the event", state: "done" },
                { label: `Placing ${formatNumber(event.seats_total)} seats on the plan`, state: "active" },
              ]}
            />
          )}
        </div>
      ) : (
        <>
          <VenueCanvas
            className="sv-canvas"
            frameloop="demand"
            dpr={inventory.seats.length >= 5000 ? [1, 1.1] : inventory.seats.length >= 1000 ? [1, 1.25] : [1, 1.75]}
            shadows={inventory.seats.length < 5000}
          >
            <VenueScene
              config={displayConfig ?? inventory.config}
              seats={inventory.seats}
              priceCategories={inventory.priceCategories}
              selectedIds={selectedIds}
              hoveredId={hoveredId}
              previewSeat={previewSeatObj}
              lighting={lighting}
              cameraView="interior"
              cameraPreset={cameraPreset}
              technicalView={inventory.config.type === "cinema" && cameraPreset === "technical"}
              cinemaFormat={cinemaFormat}
              seatStyleOverride={seatStyleOverride}
              eventSlug={event.slug}
              category={event.category}
              resetToken={viewReset}
              trailerId={trailerId}
              trailerOpen={trailerOpen}
              trailerMuted={trailerMuted}
              onHover={setHovered}
              onSelect={toggleSeat}
            />
          </VenueCanvas>

          {cueDimming && (
            <button
              type="button"
              className="sv-house-cue"
              onClick={() => setCueDimming(false)}
              aria-label="House lights down, skip cue"
            >
              House lights down · click to skip
            </button>
          )}

          <div className="sv-explore-top">
            <div className="sv-explore-title">
              <Link to={`/events/${event.slug}`} className="sv-backlink sv-explore-backlink">
                <IconBack size={15} />
                <span>{event.title}</span>
              </Link>
              <p>
                {event.venue.name}, {event.venue.city} · {formatEventDate(event.starts_at)} ·{" "}
                <span title="Sightline values are calculated from the venue model, not measured">
                  geometry-simulated preview{showTime && showLanguage ? ` · Illustrative preview: ${showLanguage}, ${showTime}` : ""}
                </span>
              </p>
            </div>
            <div className="sv-explore-tools">
              {inventory.config.type === "cinema" && (
                <>
                  <label className="sv-lighting-control">
                    <span>House</span>
                    <select aria-label="Auditorium lighting" value={lighting} onChange={(change) => setLightingOverride(change.target.value as SceneLighting)}>
                      {Object.entries(SCENE_LIGHTING_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </label>
                  {!previewSeatObj && (
                    <div className="sv-camera-presets" role="group" aria-label="Cinema interior viewpoints">
                      {CAMERA_PRESET_LABELS.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className={`sv-btn sv-btn--small ${cameraPreset === item.key ? "sv-btn--primary" : "sv-btn--ghost"}`}
                          aria-pressed={cameraPreset === item.key}
                          title={item.title}
                          onClick={() => setCameraPreset(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!previewSeatObj && (
                <button
                  type="button"
                  className="sv-btn sv-btn--ghost sv-btn--small"
                  onClick={() => {
                    setCameraPreset("overview");
                    setViewReset((count) => count + 1);
                  }}
                  title="Fly back to the house overview"
                >
                  Reset view
                </button>
              )}
              <div ref={controlsWrapRef} className="sv-controls-anchor">
                <button
                  type="button"
                  className={`sv-btn sv-btn--small sv-controls-btn ${helpOpen ? "sv-btn--primary" : "sv-btn--ghost"}`}
                  onClick={() => setHelpOpen((open) => !open)}
                  aria-expanded={helpOpen}
                  aria-controls="explore-controls-popover"
                  aria-label="Controls and keyboard shortcuts"
                  title="Controls & shortcuts"
                >
                  <IconHelp size={16} />
                  <span className="sv-controls-btn-text">Controls</span>
                </button>
                {helpOpen && <ControlsLegendPopover onClose={() => setHelpOpen(false)} />}
              </div>
              <button
                type="button"
                className={`sv-btn sv-btn--small ${indexOpen && !previewSeatObj ? "sv-btn--primary" : "sv-btn--ghost"}`}
                onClick={() => {
                  if (previewSeatObj) previewSeat(null);
                  setIndexOpen(previewSeatObj ? true : !indexOpen);
                }}
                aria-expanded={indexOpen && !previewSeatObj}
                aria-controls="seat-index-panel"
              >
                {indexOpen && !previewSeatObj ? "Hide seat index" : "Seat index"}
              </button>
            </div>
          </div>

          {inventory.config.type === "cinema" && !previewSeatObj && (
            <div className="sv-cinema-dock-top">
              <CinemaDock
                activeSeat={hoveredSeat ?? selectedSeats[selectedSeats.length - 1] ?? null}
                bestSeat={bestSeat}
                format={cinemaFormat}
                trailerId={trailerId}
                trailerOpen={trailerOpen}
                trailerMuted={trailerMuted}
                isFullscreen={isFullscreen}
                onOpenSeatIndex={() => setIndexOpen((open) => !open)}
                onJumpBestSeat={() => {
                  if (bestSeat) previewSeat(bestSeat.id);
                }}
                onCycleFormat={setCinemaFormat}
                onToggleTrailer={() => setTrailerOpen((open) => !open)}
                onToggleMute={() => setTrailerMuted((m) => !m)}
                onToggleFullscreen={toggleFullscreen}
                onToggleControls={() => setHelpOpen((open) => !open)}
              />
            </div>
          )}

          {previewSeatObj ? (
            <>
              <div className="sv-viewfinder-wrap">
                {inventory.config.type === "cinema" && (
                  <div className="sv-cinema-dock-seated">
                    <CinemaDock
                      activeSeat={previewSeatObj}
                      bestSeat={bestSeat}
                      format={cinemaFormat}
                      trailerId={trailerId}
                      trailerOpen={trailerOpen}
                      trailerMuted={trailerMuted}
                      isFullscreen={isFullscreen}
                      onOpenSeatIndex={() => {
                        previewSeat(null);
                        setIndexOpen(true);
                      }}
                      onJumpBestSeat={() => {
                        if (bestSeat) previewSeat(bestSeat.id);
                      }}
                      onCycleFormat={setCinemaFormat}
                      onToggleTrailer={() => setTrailerOpen((open) => !open)}
                      onToggleMute={() => setTrailerMuted((m) => !m)}
                      onToggleFullscreen={toggleFullscreen}
                      onToggleControls={() => setHelpOpen((open) => !open)}
                    />
                  </div>
                )}
                <ViewFinder
                  seat={previewSeatObj}
                  category={categoryByKey.get(previewSeatObj.priceKey)}
                  currency={inventory.currency}
                  selected={selectedIds.includes(previewSeatObj.id)}
                  inCompare={compareIds.includes(previewSeatObj.id)}
                  onSelect={(seat) => toggleSeat(seat.id)}
                  onToggleCompare={(seat) => toggleCompare(event.slug, seat.id)}
                  onExit={() => previewSeat(null)}
                />
              </div>
              <p className="sv-lookhint" aria-hidden="true">
                Drag to look around · scroll or pinch to zoom · arrow keys also turn the camera
              </p>
            </>
          ) : (
            <>
              <div className="sv-explore-hover">
                <SeatPlate
                  seat={hoveredSeat}
                  category={hoveredSeat ? categoryByKey.get(hoveredSeat.priceKey) : undefined}
                  currency={inventory.currency}
                  selected={hoveredSeat ? selectedIds.includes(hoveredSeat.id) : false}
                  inCompare={hoveredSeat ? compareIds.includes(hoveredSeat.id) : false}
                  onView={(seat) => previewSeat(seat.id)}
                  onToggleCompare={(seat) => toggleCompare(event.slug, seat.id)}
                />
              </div>
              {indexOpen && (
                <div id="seat-index-panel" className="sv-index-wrap">
                  <SeatIndexPanel
                    inventory={inventory}
                    selectedIds={selectedIds}
                    previewSeatId={previewSeatId}
                    onToggleSeat={toggleSeat}
                    onClose={() => setIndexOpen(false)}
                  />
                </div>
              )}
              <div className="sv-explore-tray">
                <SelectionTray
                  seats={selectedSeats}
                  previewSeatId={previewSeatId}
                  currency={inventory.currency}
                  busy={holding}
                  compareCount={compareIds.length}
                  onPreview={previewSeat}
                  onRemove={removeSelected}
                  onClear={clearSelection}
                  onHold={() => void doHold()}
                  onCompare={() => navigate("/compare")}
                />
                {selectedIds.length >= MAX_SELECTED_SEATS && (
                  <p className="sv-tray-note">Maximum {MAX_SELECTED_SEATS} seats per booking.</p>
                )}
              </div>
            </>
          )}

          {(notice || localNotice) && (
            <div className="sv-toast sv-panel" role="status">
              <span>{localNotice ?? notice}</span>
              <button
                type="button"
                className="sv-icon-btn"
                onClick={() => {
                  setNotice(null);
                  setLocalNotice(null);
                }}
                aria-label="Dismiss message"
              >
                <IconClose size={15} />
              </button>
            </div>
          )}
          <span className="sv-sr-only" aria-live="polite">
            {selectedSeats.length === 0 ? "No seats selected." : `${selectedSeats.length} ${seatWord} selected.`}
          </span>
        </>
      )}

      <AuthDialog
        open={authOpen}
        mode="login"
        reason={HOLD_REASON}
        onClose={() => {
          setAuthOpen(false);
          pendingHold.current = false;
        }}
        onSuccess={onAuthSuccess}
      />
    </div>
  );
}
