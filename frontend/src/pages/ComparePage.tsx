import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { RatingDots } from "../components/ExplorePanels";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { useEventInventory } from "../hooks/useInventory";
import { ApiError, api } from "../lib/api";
import {
  formatAngle,
  formatDistance,
  formatMoney,
  QUALITY_LABELS,
  seatIdentity,
} from "../lib/format";
import type { EventDetail } from "../lib/types";
import { useExploreStore } from "../store/explore";
import { SeatMiniCanvas } from "../three/VenueCanvas";

export function ComparePage() {
  const navigate = useNavigate();
  const compare = useExploreStore((state) => state.compare);
  const removeCompare = useExploreStore((state) => state.removeCompare);
  const clearCompare = useExploreStore((state) => state.clearCompare);
  const inventory = useExploreStore((state) => state.inventory);
  const invStatus = useExploreStore((state) => state.status);
  const invError = useExploreStore((state) => state.error);

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Compare seats · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!compare.eventSlug || compare.seatIds.length === 0) {
      setEvent(null);
      return;
    }
    let cancelled = false;
    setEventError(null);
    api
      .getEvent(compare.eventSlug)
      .then((data) => {
        if (!cancelled) setEvent(data);
      })
      .catch((caught) => {
        if (!cancelled) setEventError(caught instanceof ApiError ? caught.message : "Could not load the event.");
      });
    return () => {
      cancelled = true;
    };
  }, [compare.eventSlug, compare.seatIds.length]);

  useEventInventory(event?.id ?? null, { live: false });

  if (compare.seatIds.length === 0) {
    return (
      <main className="sv-page sv-util-page">
        <EmptyState
          title="No seats to compare yet"
          text="Open any event's 3D seat map, view a seat and choose “Add to compare”. You can compare up to four seats side by side."
          action={
            <Link to="/events" className="sv-btn sv-btn--primary">
              Find an event
            </Link>
          }
        />
      </main>
    );
  }

  if (eventError) {
    return (
      <main className="sv-page sv-util-page">
        <ErrorState
          title="Comparison unavailable"
          message={eventError}
          action={
            <button
              type="button"
              className="sv-btn sv-btn--ghost"
              onClick={() => {
                clearCompare();
                navigate("/events");
              }}
            >
              Clear comparison and browse events
            </button>
          }
        />
      </main>
    );
  }

  const hasInventory = event !== null && inventory !== null && inventory.eventId === event.id && invStatus === "ready";

  if (event === null || (!hasInventory && invStatus !== "error")) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Loading your seats…" text="Rebuilding each seat's perspective from the venue model." />
      </main>
    );
  }

  if (!hasInventory || !inventory) {
    return (
      <main className="sv-page sv-util-page">
        <ErrorState title="Seat map unavailable" message={invError ?? "Could not load the seat inventory."} />
      </main>
    );
  }

  const seats = compare.seatIds
    .map((id) => inventory.seatsById.get(id))
    .filter((seat): seat is NonNullable<typeof seat> => Boolean(seat));
  if (seats.length === 0) {
    return (
      <main className="sv-page sv-util-page">
        <EmptyState
          title="These seats are no longer in the inventory"
          text="The event layout may have changed. Clear the comparison and pick seats again."
          action={
            <button type="button" className="sv-btn sv-btn--primary" onClick={clearCompare}>
              Clear comparison
            </button>
          }
        />
      </main>
    );
  }

  const obstructionLabels = new Map(event.resolved_config.obstructions.map((item) => [item.id, item.label]));
  const cheapest = Math.min(...seats.map((seat) => seat.priceCents));
  const primaryTarget = seats[0].sightline?.primary_target ?? "Viewing target";

  const rows: { label: string; render: (index: number) => React.ReactNode }[] = [
    {
      label: "Price",
      render: (index) => <strong className="sv-num">{formatMoney(seats[index].priceCents, inventory.currency)}</strong>,
    },
    {
      label: "Compared with the cheapest",
      render: (index) => {
        const extra = seats[index].priceCents - cheapest;
        return extra === 0 ? <span className="sv-badge sv-badge--brass">Lowest price</span> : <span className="sv-num">{`+${formatMoney(extra, inventory.currency)}`}</span>;
      },
    },
    {
      label: `Distance to ${primaryTarget.toLowerCase()}`,
      render: (index) => <span className="sv-num">{seats[index].sightline ? formatDistance(seats[index].sightline!.distance_m) : "—"}</span>,
    },
    {
      label: "Viewing elevation",
      render: (index) => <span className="sv-num">{seats[index].sightline ? formatAngle(seats[index].sightline!.elevation_deg) : "—"}</span>,
    },
    {
      label: "Off-axis angle",
      render: (index) => <span className="sv-num">{seats[index].sightline ? formatAngle(seats[index].sightline!.offset_deg) : "—"}</span>,
    },
    {
      label: "Seat elevation",
      render: (index) => <span className="sv-num">{seats[index].elevation.toFixed(1)} m above floor datum</span>,
    },
    {
      label: "Sightline estimate",
      render: (index) => {
        const sight = seats[index].sightline;
        if (!sight) return "—";
        return (
          <span className="sv-compare-quality">
            <span className={`sv-quality sv-quality--${sight.quality}`}>{QUALITY_LABELS[sight.quality]}</span>
            <RatingDots rating={sight.rating} />
          </span>
        );
      },
    },
    {
      label: "Accessibility",
      render: (index) =>
        seats[index].accessible
          ? "Designated location · access unverified"
          : "Standard fixed seating",
    },
    {
      label: "Modelled obstructions",
      render: (index) => {
        const blockers = seats[index].sightline?.blockers ?? [];
        if (blockers.length === 0) return "None detected";
        return blockers.map((id) => obstructionLabels.get(id) ?? id).join(", ");
      },
    },
  ];

  return (
    <main className="sv-page sv-compare">
      <div className="sv-compare-head">
        <div>
          <Link to={`/events/${event.slug}`} className="sv-backlink">
            ← {event.title}
          </Link>
          <h1>Compare seats</h1>
          <p className="sv-lede">
            {event.venue.name}, {event.venue.city}. Each view is rendered from the seat's real coordinates in the
            venue model.
          </p>
        </div>
        <div className="sv-compare-head-actions">
          <Link to={`/events/${event.slug}/explore`} className="sv-btn sv-btn--primary">
            Open 3D seat map
          </Link>
          <button
            type="button"
            className="sv-btn sv-btn--ghost"
            onClick={() => {
              clearCompare();
              navigate(`/events/${event.slug}/explore`);
            }}
          >
            Clear comparison
          </button>
        </div>
      </div>

      <div className="sv-compare-scroll">
        <div className="sv-compare-grid" style={{ gridTemplateColumns: `minmax(150px, 0.7fr) repeat(${seats.length}, minmax(220px, 1fr))` }}>
          <div className="sv-compare-cell sv-compare-corner">
            <p className="sv-muted">Seat</p>
          </div>
          {seats.map((seat) => {
            const category = inventory.priceCategories.find((item) => item.key === seat.priceKey);
            return (
              <article key={seat.id} className="sv-compare-card" aria-label={`Seat ${seat.number}, row ${seat.rowLabel}`}>
                <div className="sv-compare-view">
                  <SeatMiniCanvas eventSlug={event.slug} inventory={inventory} seat={seat} config={inventory.config} />
                  <span className="sv-compare-view-tag">View from seat</span>
                </div>
                <div className="sv-compare-card-body">
                  <h2>{seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}</h2>
                  <p className="sv-muted">
                    {category?.name ?? seat.tier} · {formatMoney(seat.priceCents, inventory.currency)}
                  </p>
                  <button type="button" className="sv-btn sv-btn--quiet sv-btn--small" onClick={() => removeCompare(seat.id)}>
                    Remove from comparison
                  </button>
                </div>
              </article>
            );
          })}

          {rows.map((row) => (
            <div key={row.label} className="sv-compare-row">
              <div className="sv-compare-cell sv-compare-label">{row.label}</div>
              {seats.map((seat, index) => (
                <div key={seat.id} className="sv-compare-cell">
                  {row.render(index)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="sv-provenance">
        Sightlines are estimates based on lines from the seated eye point to the {primaryTarget.toLowerCase()}.
        The calculation checks modelled obstructions and excludes other people and chairs.
        {inventory.seats.length >= 1000 && " The comparison omits chairs in large venues. Open the 3D seat map to see every seat."}
      </p>
    </main>
  );
}
