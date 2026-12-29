import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { DecisionLadder } from "../components/DecisionLadder";
import { ErrorState, EventDetailSkeleton } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import {
  categoryLabel,
  formatEventDate,
  formatLongDate,
  formatMoney,
  formatNumber,
  venueTypeLabel,
} from "../lib/format";
import type { EventDetail, ShowtimeSlot } from "../lib/types";
import { useExploreStore } from "../store/explore";

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function formatRuntime(minutes?: number | null): string | null {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export function EventDetailPage() {
  const { slug = "" } = useParams();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [selectedLang, setSelectedLang] = useState<string>("All");
  const compare = useExploreStore((state) => state.compare);

  useEffect(() => {
    const controller = new AbortController();
    setEvent(null);
    setError(null);
    setTrailerOpen(false);
    setSelectedLang("All");
    api
      .getEvent(slug, undefined, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setEvent(data);
        document.title = `${data.title} · SeatVerse 3D`;
      })
      .catch((caught) => {
        if (controller.signal.aborted || (caught instanceof Error && caught.name === "AbortError")) return;
        setError(caught instanceof ApiError ? caught.message : "Could not load this event.");
      });
    return () => {
      controller.abort();
    };
  }, [slug]);

  const layout = event?.layout ?? {};
  const languages = useMemo(() => {
    const fromEvent = event?.languages;
    if (Array.isArray(fromEvent) && fromEvent.length > 0) return fromEvent;
    return Array.isArray(layout.languages) ? (layout.languages as unknown[]).filter((x): x is string => typeof x === "string") : [];
  }, [event?.languages, layout.languages]);

  const formats = useMemo(() => {
    const fromEvent = event?.formats;
    if (Array.isArray(fromEvent) && fromEvent.length > 0) return fromEvent;
    return Array.isArray(layout.formats) ? (layout.formats as unknown[]).filter((x): x is string => typeof x === "string") : [];
  }, [event?.formats, layout.formats]);

  const showtimes = useMemo(() => {
    if (!Array.isArray(layout.showtimes)) return [] as ShowtimeSlot[];
    return (layout.showtimes as unknown[]).filter(
      (item): item is ShowtimeSlot =>
        Boolean(item) && typeof item === "object" && typeof (item as ShowtimeSlot).time === "string" && typeof (item as ShowtimeSlot).language === "string",
    );
  }, [layout.showtimes]);

  const filteredShowtimes = useMemo(() => {
    if (selectedLang === "All") return showtimes;
    return showtimes.filter((slot) => slot.language === selectedLang);
  }, [showtimes, selectedLang]);

  const trailerId = typeof layout.trailer_youtube_id === "string" && YOUTUBE_ID_RE.test(layout.trailer_youtube_id) ? layout.trailer_youtube_id : null;
  const nowShowing = Boolean(event?.now_showing ?? layout.now_showing);
  const certificate = event?.certificate || (typeof layout.certificate === "string" ? layout.certificate : "");
  const runtimeLabel = formatRuntime(event?.runtime_minutes ?? (typeof layout.runtime_minutes === "number" ? layout.runtime_minutes : null));

  if (error) {
    return (
      <div className="sv-page sv-util-page">
        <ErrorState
          title="Event not found"
          message={error}
          action={
            <Link to="/events" className="sv-btn sv-btn--ghost">
              Browse events
            </Link>
          }
        />
      </div>
    );
  }
  if (!event) {
    return <EventDetailSkeleton />;
  }

  const hasCompare = compare.eventSlug === event.slug && compare.seatIds.length > 0;
  const defaultExploreUrl =
    filteredShowtimes.length > 0
      ? `/events/${event.slug}/explore?format=${encodeURIComponent(filteredShowtimes[0].format)}&language=${encodeURIComponent(filteredShowtimes[0].language)}&time=${encodeURIComponent(filteredShowtimes[0].time)}`
      : `/events/${event.slug}/explore`;

  return (
    <main className="sv-page sv-event-detail" data-gel={event.category}>
      <Link to="/events" className="sv-backlink">
        ← All events
      </Link>

      <header className="sv-event-hero">
        <span className="sv-poster-gel sv-detail-gel" aria-hidden="true" />
        <p className="sv-event-kicker">
          {categoryLabel(event.category)} · {event.venue.name}, {event.venue.city}
        </p>
        <h1>{event.title}</h1>
        <p className="sv-event-performer">{event.performer}</p>
        {(nowShowing || certificate || runtimeLabel || languages.length > 0 || formats.length > 0) && (
          <div className="sv-movie-tags" aria-label="Movie details">
            {event.slug==="night-train-to-oslo"?<span className="sv-movie-pill">Fictional event · Demonstration only</span>:nowShowing && <span className="sv-movie-pill is-live">Now Showing</span>}
            {certificate && <span className="sv-movie-pill">{certificate}</span>}
            {runtimeLabel && <span className="sv-movie-pill">{runtimeLabel}</span>}
            {languages.length > 0 && <span className="sv-movie-pill">{languages.join(", ")}</span>}
            {formats.length > 0 && <span className="sv-movie-pill">{formats.join(" · ")}</span>}
          </div>
        )}
        <dl className="sv-event-facts">
          <div>
            <dt>Date</dt>
            <dd>{formatLongDate(event.starts_at)}</dd>
          </div>
          {event.doors_open_at && (
            <div>
              <dt>Doors</dt>
              <dd>{formatEventDate(event.doors_open_at)}</dd>
            </div>
          )}
          <div>
            <dt>Venue</dt>
            <dd>
              {event.venue.name} · {formatNumber(event.seats_total)} seats
            </dd>
          </div>
          <div>
            <dt>Availability</dt>
            <dd>
              {formatNumber(event.seats_available)} of {formatNumber(event.seats_total)} seats open
            </dd>
          </div>
        </dl>
        <div className="sv-event-actions">
          <Link to={defaultExploreUrl} className="sv-btn sv-btn--primary sv-btn--large">
            Open the 3D seat map
          </Link>
          {trailerId && (
            <button
              type="button"
              className="sv-btn sv-btn--ghost sv-btn--large"
              aria-expanded={trailerOpen}
              onClick={() => setTrailerOpen((open) => !open)}
            >
              {trailerOpen ? "Hide trailer" : "▶ Watch trailer"}
            </button>
          )}
          {hasCompare && (
            <Link to="/compare" className="sv-btn sv-btn--ghost sv-btn--large">
              Compare your seats ({compare.seatIds.length})
            </Link>
          )}
        </div>
        {trailerOpen && trailerId && (
          <div className="sv-trailer-panel sv-panel" aria-label="YouTube trailer">
            <div className="sv-trailer-head">
              <span>Official Trailer · YouTube</span>
              <a
                href={`https://www.youtube.com/watch?v=${trailerId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="sv-textlink"
              >
                Open on YouTube ↗
              </a>
            </div>
            <div className="sv-trailer-frame">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${trailerId}?rel=0&autoplay=1`}
                title={`${event.title} trailer`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        )}
      </header>

      {showtimes.length > 0 && (
        <section className="sv-showtimes" aria-labelledby="showtimes-title">
          <div className="sv-showtimes-head">
            <div>
              <h2 id="showtimes-title">Auditorium previews</h2>
              <p className="sv-muted">Try different screen formats and languages. These are illustrative previews; the ticket is tied to the event date and time above, not a separately bookable showtime.</p>
            </div>
            {languages.length > 1 && (
              <div className="sv-filter-chips" role="group" aria-label="Filter showtimes by language">
                {["All", ...languages].map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    className={`sv-filter-chip${selectedLang === lang ? " is-active" : ""}`}
                    aria-pressed={selectedLang === lang}
                    onClick={() => setSelectedLang(lang)}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="sv-showtimes-grid">
            {filteredShowtimes.map((slot) => (
              <Link
                key={slot.id}
                to={`/events/${event.slug}/explore?format=${encodeURIComponent(slot.format)}&language=${encodeURIComponent(slot.language)}&time=${encodeURIComponent(slot.time)}`}
                className="sv-showtime-card sv-panel"
              >
                <strong className="sv-showtime-time sv-num">{slot.time}</strong>
                <span className="sv-showtime-meta">
                  {slot.language} · {slot.format_label}
                </span>
                <span className="sv-showtime-screen">
                  {slot.screen} · Preview only
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <DecisionLadder event={event} />

      <div className="sv-event-columns">
        <section aria-labelledby="about-title">
          <h2 id="about-title">About this event</h2>
          <p className="sv-body-copy">{event.description}</p>

          <h3 className="sv-subhead">Seat prices</h3>
          <ul className="sv-price-list">
            {event.price_categories.map((category) => {
              const stats = event.stats.by_category[category.key] ?? { total: 0, available: 0 };
              return (
                <li key={category.key}>
                  <span className="sv-tier-swatch" style={{ background: category.color }} aria-hidden="true" />
                  <span className="sv-price-name">
                    <strong>{category.name}</strong>
                    <span className="sv-muted">
                      {formatNumber(stats.available)} of {formatNumber(stats.total)} seats open
                    </span>
                  </span>
                  <span className="sv-price-value sv-num">{formatMoney(category.price_cents, event.currency)}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="sv-venue-facts" aria-labelledby="venue-title">
          <h2 id="venue-title">{event.venue.name}</h2>
          <p className="sv-muted">
            {venueTypeLabel(event.venue.venue_type)} · {event.venue.city}, {event.venue.country}
          </p>
          <p className="sv-body-copy">{event.venue.description}</p>
          <dl className="sv-fact-grid">
            {event.venue.levels.map((level) => (
              <div key={level.id}>
                <dt>{level.name}</dt>
                <dd className="sv-num">
                  {formatNumber(level.seat_count)} seats · {level.section_count} sections
                </dd>
              </div>
            ))}
          </dl>
          <p className="sv-provenance">
            Model provenance: <strong>geometry simulation</strong>. The venue is generated from a SeatVerse
            configuration; seat views and sightlines are computed from that geometry and are not photographic
            or surveyed.
          </p>
        </aside>
      </div>
    </main>
  );
}
