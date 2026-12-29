import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatEventDate, formatMoney, formatShortDate } from "../lib/format";
import type { Booking } from "../lib/types";
import { useAuthStore } from "../store/auth";

export function BookingsPage() {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    document.title = "Your bookings · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setBookings(null);
    setError(null);
    api
      .myBookings(token)
      .then((list) => {
        if (!cancelled) setBookings(list);
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearSession();
          return;
        }
        setError(caught instanceof ApiError ? caught.message : "Could not load your bookings.");
      });
    return () => {
      cancelled = true;
    };
  }, [user, token, reloadKey, clearSession]);

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user) return <Navigate to="/login?next=/bookings" replace />;

  return (
    <main className="sv-page sv-catalog">
      <header className="sv-page-head">
        <h1>Your bookings</h1>
        <p className="sv-lede">Confirmed seats, in date order of booking. Each reference is unique to one booking.</p>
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
      ) : bookings === null ? (
        <LoadingState title="Loading your bookings…" />
      ) : bookings.length === 0 ? (
        <EmptyState
          title="No bookings yet"
          text="When you hold and confirm seats, the booking appears here with its reference and seat list."
          action={
            <Link to="/events" className="sv-btn sv-btn--primary">
              Find an event
            </Link>
          }
        />
      ) : (
        <ul className="sv-booking-list">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <Link to={`/bookings/${booking.reference}`} className="sv-booking-row">
                <div className="sv-booking-ref">
                  <span className="sv-booking-ref-code sv-num">{booking.reference}</span>
                  <span className="sv-status sv-status--selected">{booking.status === "confirmed" ? "Confirmed" : "Cancelled"}</span>
                </div>
                <div className="sv-booking-main">
                  <h2>{booking.event.title}</h2>
                  <p className="sv-muted">
                    {booking.event.venue.name}, {booking.event.venue.city} · {formatEventDate(booking.event.starts_at)}
                  </p>
                  <p className="sv-booking-seats">
                    {booking.seats.map((seat) => `${seat.section_code} · ${seat.row_label}${seat.seat_number}`).join("  /  ")}
                  </p>
                </div>
                <div className="sv-booking-amount">
                  <strong className="sv-num">{formatMoney(booking.total_cents, booking.currency)}</strong>
                  <span className="sv-muted">Booked {formatShortDate(booking.created_at)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
