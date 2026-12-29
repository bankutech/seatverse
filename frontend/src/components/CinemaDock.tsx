import type { Seat } from "../lib/types";
import { CINEMA_FORMAT_LABELS, CINEMA_FORMAT_ORDER, type CinemaFormat } from "../venue-engine/cinemaFormats";
import { computeSeatScore } from "../venue-engine/sightlines";

export type { CinemaFormat };

export interface CinemaDockProps {
  activeSeat: Seat | null;
  bestSeat: Seat | null;
  format: CinemaFormat;
  trailerId: string | null;
  trailerOpen: boolean;
  trailerMuted: boolean;
  isFullscreen: boolean;
  onOpenSeatIndex: () => void;
  onJumpBestSeat: () => void;
  onCycleFormat: (next: CinemaFormat) => void;
  onToggleTrailer: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onToggleControls: () => void;
}

export function CinemaDock({
  activeSeat,
  bestSeat,
  format,
  trailerId,
  trailerOpen,
  trailerMuted,
  isFullscreen,
  onOpenSeatIndex,
  onJumpBestSeat,
  onCycleFormat,
  onToggleTrailer,
  onToggleMute,
  onToggleFullscreen,
  onToggleControls,
}: CinemaDockProps) {
  const displaySeat = activeSeat ?? bestSeat;
  const score = displaySeat?.sightline ? computeSeatScore(displaySeat.sightline) : 95;
  const ringColor = score >= 80 ? "#22c55e" : score >= 60 ? "#eab308" : "#ef4444";
  const circumference = 2 * Math.PI * 14;
  const offset = circumference * (1 - score / 100);
  const nextFormat = CINEMA_FORMAT_ORDER[(CINEMA_FORMAT_ORDER.indexOf(format) + 1) % CINEMA_FORMAT_ORDER.length];

  const seatLabel = activeSeat
    ? `Seat ${activeSeat.rowLabel}${activeSeat.number}`
    : bestSeat
      ? `Best ${bestSeat.rowLabel}${bestSeat.number}`
      : "Pick seat";

  return (
    <div className="sv-cinema-dock" role="toolbar" aria-label="Cinema simulator controls">
      <button
        type="button"
        className="sv-dock-seat-pill"
        onClick={onOpenSeatIndex}
        title="Open seat index"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: "#dc2626" }}>
          <path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8h1.5a1.5 1.5 0 0 1 1.5 1.5V19a1 1 0 0 1-1 1h-1v2h-2v-2H7v2H5v-2H4a1 1 0 0 1-1-1v-5.5A1.5 1.5 0 0 1 4.5 12H6V4Z" />
        </svg>
        <span>{seatLabel}</span>
      </button>

      <div className="sv-dock-score" title={`Seat score: ${score}/100`} aria-label={`Seat score ${score} out of 100`}>
        <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="3.2" />
          <circle
            cx="18"
            cy="18"
            r="14"
            fill="none"
            stroke={ringColor}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform="rotate(-90 18 18)"
          />
        </svg>
        <span className="sv-dock-score-num">{score}</span>
      </div>

      <button
        type="button"
        className="sv-dock-icon-btn"
        onClick={onJumpBestSeat}
        disabled={!bestSeat}
        title={bestSeat ? `Jump to best seat (${bestSeat.section} · ${bestSeat.rowLabel}${bestSeat.number})` : "Best seat unavailable"}
        aria-label="Jump to best seat"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2l2.1 4.3 4.7.7-3.4 3.3.8 4.7L12 12.8 7.8 15l.8-4.7L5.2 7l4.7-.7L12 2z" fill="#ef4444" />
          <rect x="6" y="16.5" width="12" height="3" rx="1.2" fill="#e5e7eb" />
          <rect x="4" y="14" width="2" height="6" rx="1" fill="#9ca3af" />
          <rect x="18" y="14" width="2" height="6" rx="1" fill="#9ca3af" />
        </svg>
      </button>

      <span className="sv-dock-divider" aria-hidden="true" />

      {trailerId && (
        <>
          <button
            type="button"
            className="sv-dock-play-btn"
            onClick={onToggleTrailer}
            aria-pressed={trailerOpen}
            aria-label={trailerOpen ? "Close trailer" : "Watch trailer"}
            title={trailerOpen ? "Close trailer" : "Watch trailer"}
          >
            {trailerOpen ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="sv-dock-icon-btn"
            onClick={onToggleMute}
            aria-pressed={trailerMuted}
            aria-label={trailerMuted ? "Unmute trailer" : "Mute trailer"}
            title={trailerMuted ? "Unmute trailer" : "Mute trailer"}
          >
            {trailerMuted ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="sv-dock-thumb-btn"
            onClick={onToggleTrailer}
            title="Play movie trailer"
            aria-label="Preview movie trailer"
          >
            <img
              src={`https://i.ytimg.com/vi/${trailerId}/mqdefault.jpg`}
              alt=""
              width={46}
              height={26}
              loading="lazy"
            />
          </button>
        </>
      )}

      <button
        type="button"
        className="sv-dock-format-btn"
        onClick={() => onCycleFormat(nextFormat)}
        title={`Switch cinema format (next: ${CINEMA_FORMAT_LABELS[nextFormat]})`}
      >
        <svg width="17" height="13" viewBox="0 0 24 18" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="22" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
          <rect x="4.5" y="4.5" width="15" height="9" rx="1" stroke="currentColor" strokeDasharray="2 1.5" strokeWidth="1.2" opacity="0.7" />
        </svg>
        <span>{CINEMA_FORMAT_LABELS[format]}</span>
      </button>

      <span className="sv-dock-divider" aria-hidden="true" />

      <button
        type="button"
        className="sv-dock-icon-btn"
        onClick={onToggleFullscreen}
        aria-pressed={isFullscreen}
        aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
        </svg>
      </button>

      <button
        type="button"
        className="sv-dock-icon-btn"
        onClick={onToggleControls}
        aria-label="Controls and shortcuts"
        title="Controls & shortcuts"
      >
        <span style={{ fontWeight: 700, fontSize: "0.95rem" }}>?</span>
      </button>
    </div>
  );
}
