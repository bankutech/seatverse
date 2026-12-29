import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { EmptyState, ErrorState, EventsListSkeleton } from "../components/StateViews";
import { api } from "../lib/api";
import { categoryLabel, formatEventDate, formatMoney, formatNumber, percent } from "../lib/format";
import type { EventSummary } from "../lib/types";
import { useScrollReveal } from "../lib/useScrollEffects";

const CATEGORIES = [
  { key: "", label: "All" },
  { key: "concert", label: "Concerts" },
  { key: "sport", label: "Sport" },
  { key: "cinema", label: "Cinema" },
  { key: "theatre", label: "Theatre" },
  { key: "talk", label: "Talks" },
];

export function EventsPage() {
  const [params, setParams] = useSearchParams();
  const category = params.get("category") ?? "";
  const venue = params.get("venue") ?? "";
  const query = params.get("q") ?? "";
  const [search, setSearch] = useState(query);
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const catalogRef = useRef<HTMLElement>(null);

  useScrollReveal(catalogRef, events?.length ?? 0);

  useEffect(() => {
    document.title = "Events · SeatVerse 3D";
  }, []);

  useEffect(() => {
    setSearch(query);
  }, [query]);

  const updateParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set(key, value);
      else next.delete(key);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  // Debounce live typing so search stays responsive without hammering the API.
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === query) return;
    const timer = window.setTimeout(() => updateParam("q", trimmed), 280);
    return () => window.clearTimeout(timer);
  }, [search, query, updateParam]);

  useEffect(() => {
    const controller = new AbortController();
    setEvents(null);
    setError(null);
    api
      .listEvents(
        { category: category || undefined, venue: venue || undefined, q: query || undefined },
        { signal: controller.signal },
      )
      .then((list) => {
        if (!controller.signal.aborted) setEvents(list);
      })
      .catch((caught) => {
        if (controller.signal.aborted || (caught instanceof Error && caught.name === "AbortError")) return;
        setError(caught instanceof Error ? caught.message : "Could not load events.");
      });
    return () => {
      controller.abort();
    };
  }, [category, venue, query, reloadKey]);

  const heading = useMemo(() => {
    if (category) return `${categoryLabel(category)} events`;
    return "Events on sale";
  }, [category]);

  return (
    <main ref={catalogRef} className="sv-page sv-catalog">
      <header className="sv-page-head">
        <h1>{heading}</h1>
        <p className="sv-lede">
          Every event runs on SeatVerse's own demonstration inventory. Open an event to explore the venue in 3D
          and try the view from any seat.
        </p>
      </header>

      <div className="sv-filters" role="search">
        <div className="sv-filter-chips" role="group" aria-label="Filter by category">
          {CATEGORIES.map((item) => (
            <button
              key={item.key || "all"}
              type="button"
              data-gel={item.key || undefined}
              className={`sv-filter-chip${category === item.key ? " is-active" : ""}`}
              aria-pressed={category === item.key}
              onClick={() => updateParam("category", item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <form
          className="sv-search"
          onSubmit={(event) => {
            event.preventDefault();
            updateParam("q", search.trim());
          }}
        >
          <label className="sv-sr-only" htmlFor="event-search">
            Search events or performers
          </label>
          <input
            id="event-search"
            type="search"
            placeholder="Search events or performers"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={80}
          />
          <button type="submit" className="sv-btn sv-btn--ghost sv-btn--small">
            Search
          </button>
        </form>
      </div>

      {venue && (
        <p className="sv-active-filter">
          Showing events at <strong>{venue}</strong>{" "}
          <button type="button" className="sv-textlink" onClick={() => updateParam("venue", "")}>
            Clear venue filter
          </button>
        </p>
      )}

      {error ? (
        <ErrorState
          message={error}
          action={
            <button type="button" className="sv-btn sv-btn--ghost" onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </button>
          }
        />
      ) : events === null ? (
        <EventsListSkeleton />
      ) : events.length === 0 ? (
        <EmptyState
          title="No events match these filters"
          text="Try another category, clear the search, or browse every event."
          action={
            <button type="button" className="sv-btn sv-btn--ghost" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              Clear all filters
            </button>
          }
        />
      ) : (
        <ul className="sv-event-list sv-poster-wall">
          {events.map((event, index) => {
            const date = new Date(event.starts_at);
            const availablePercent = percent(event.seats_available, event.seats_total);
            return (
              <li
                key={event.id}
                className="sv-poster-slot"
                data-gel={event.category}
                data-reveal
                style={{ "--reveal-delay": `${Math.min(index * 60, 260)}ms` } as CSSProperties}
              >
                <Link to={`/events/${event.slug}`} className="sv-event-row sv-poster">
                  <div className="sv-poster-top">
                    <span className="sv-poster-gel" aria-hidden="true" />
                    <p className="sv-event-kicker">
                      {categoryLabel(event.category)} · {event.venue.name}, {event.venue.city}
                    </p>
                    <time className="sv-event-date" dateTime={event.starts_at}>
                      <span className="sv-event-day">{date.toLocaleDateString("en-GB", { day: "2-digit" })}</span>
                      <span className="sv-event-month">{date.toLocaleDateString("en-GB", { month: "short" })}</span>
                    </time>
                  </div>
                  <div className="sv-event-main">
                    <h2 className="sv-event-title">{event.title}</h2>
                    <p className="sv-event-performer">{event.performer}</p>
                    {(event.now_showing || (event.languages && event.languages.length > 0)) && (
                      <div className="sv-movie-tags">
                        {event.slug==="night-train-to-oslo"?<span className="sv-movie-pill">Demo screening</span>:event.now_showing && <span className="sv-movie-pill is-live">Now Showing</span>}
                        {event.certificate && <span className="sv-movie-pill">{event.certificate}</span>}
                        {event.languages && event.languages.length > 0 && (
                          <span className="sv-movie-pill">{event.languages.join(" · ")}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="sv-poster-foot">
                    <div className="sv-event-meta">
                      <span className="sv-event-when">{formatEventDate(event.starts_at)}</span>
                      <span className="sv-event-avail sv-num">
                        {formatNumber(event.seats_available)} of {formatNumber(event.seats_total)} seats open
                      </span>
                      <span className="sv-avail-bar" aria-hidden="true">
                        <span style={{ width: `${availablePercent}%` }} />
                      </span>
                    </div>
                    <div className="sv-event-price">
                      <span className="sv-from">from</span>
                      <strong className="sv-num">
                        {event.price_from_cents !== null ? formatMoney(event.price_from_cents, event.currency) : "—"}
                      </strong>
                      <span className="sv-event-cta">Open 3D house →</span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
