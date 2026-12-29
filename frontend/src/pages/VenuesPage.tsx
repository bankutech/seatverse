import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { api } from "../lib/api";
import { formatNumber, venueTypeLabel } from "../lib/format";
import type { VenueSummary } from "../lib/types";

export function VenuesPage() {
  const [venues, setVenues] = useState<VenueSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    document.title = "Venues · SeatVerse 3D";
  }, []);

  useEffect(() => {
    let cancelled = false;
    setVenues(null);
    setError(null);
    api
      .listVenues()
      .then((list) => {
        if (!cancelled) setVenues(list);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Could not load venues.");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <main className="sv-page sv-catalog">
      <header className="sv-page-head">
        <h1>Venues</h1>
        <p className="sv-lede">
          Each venue is one configuration file run through the SeatVerse geometry engine. Open an event at a
          venue to walk its 3D model seat by seat.
        </p>
      </header>

      {error ? (
        <ErrorState
          message={error}
          action={
            <button type="button" className="sv-btn sv-btn--ghost" onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </button>
          }
        />
      ) : venues === null ? (
        <LoadingState title="Loading venues…" />
      ) : venues.length === 0 ? (
        <EmptyState
          title="No venues published"
          text="Seed the demonstration data or create a venue as an organizer."
          action={
            <Link to="/manage/venues/new" className="sv-btn sv-btn--ghost">
              Open the venue builder
            </Link>
          }
        />
      ) : (
        <ul className="sv-venue-list">
          {venues.map((venue, index) => (
            <li key={venue.id} className="sv-venue-card">
              <span className="sv-venue-index sv-num" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="sv-venue-card-main">
                <p className="sv-event-kicker">
                  {venueTypeLabel(venue.venue_type)} · {venue.city}, {venue.country}
                </p>
                <h2>{venue.name}</h2>
                <p className="sv-body-copy">{venue.description}</p>
              </div>
              <div className="sv-venue-card-side">
                <p className="sv-num sv-venue-cap-big">{formatNumber(venue.capacity)}</p>
                <p className="sv-muted">seats generated from schema</p>
                <p className="sv-muted">
                  {venue.event_count} {venue.event_count === 1 ? "published event" : "published events"}
                </p>
                <Link to={`/events?venue=${venue.slug}`} className="sv-btn sv-btn--ghost sv-btn--small">
                  See events here
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
