import { useEffect, useState } from "react";

import { ConfirmButton } from "../components/ConfirmButton";
import { Link, Navigate, useParams } from "react-router-dom";

import { TicketCode } from "../components/TicketCode";
import { ErrorState, LoadingState } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatEventDate, formatLongDate, formatMoney, formatShortDate, seatIdentity } from "../lib/format";
import type { Booking } from "../lib/types";
import { useAuthStore } from "../store/auth";

export function BookingDetailPage() {
  const { reference = "" } = useParams();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Booking confirmation · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setBooking(null);
    setError(null);
    api
      .getBooking(reference, token)
      .then((data) => {
        if (!cancelled) setBooking(data);
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearSession();
          return;
        }
        setError(caught instanceof ApiError ? caught.message : "Could not load this booking.");
      });
    return () => {
      cancelled = true;
    };
  }, [reference, user, token, clearSession]);

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user) return <Navigate to={`/login?next=/bookings/${reference}`} replace />;

  if (error) {
    return (
      <main className="sv-page sv-util-page">
        <ErrorState
          title="Booking not found"
          message={error}
          action={
            <Link to="/bookings" className="sv-btn sv-btn--ghost">
              All bookings
            </Link>
          }
        />
      </main>
    );
  }
  if (!booking) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Loading your booking…" />
      </main>
    );
  }

  return (
    <main className="sv-page sv-confirmation">
      <div className="sv-confirmation-head">
        <p className="sv-confirmation-mark" aria-hidden="true">
          {booking.status === "cancelled" ? "✕" : "✓"}
        </p>
        <p className="sv-event-kicker">{booking.status === "cancelled" ? "Booking cancelled. Not valid for entry" : booking.checked_in_at ? "Checked in" : "Booking confirmed"}</p>
        <h1>{booking.event.title}</h1>
        <p className="sv-lede">
          {formatLongDate(booking.event.starts_at)} · {booking.event.venue.name}, {booking.event.venue.city}
        </p>
      </div>

      <section className="sv-confirmation-panel sv-panel" aria-labelledby="tickets-title">
        <div className="sv-confirmation-ref">
          <div>
            <p className="sv-muted">Booking reference</p>
            <p className="sv-confirmation-code sv-num" data-testid="booking-reference">
              {booking.reference}
            </p>
          </div>
          <div className="sv-confirmation-meta">
            <p>{booking.holder_name}</p>
            <p className="sv-muted">Booked {formatShortDate(booking.created_at)}</p>
            <p className="sv-muted">Paid with {booking.payment_provider} provider (no real charge)</p>
          </div>
        </div>

        {booking.status === "confirmed" && (
          <TicketCode
            reference={booking.reference}
            value={booking.ticket_token || booking.reference}
            seats={booking.seats.map((s) => `${s.row_label}-${s.seat_number}`)}
          />
        )}

        <h2 id="tickets-title">Your seats</h2>
        <ul className="sv-order-list">
          {booking.seats.map((seat, index) => (
            <li key={seat.seat_id}>
              <span className="sv-order-index sv-num">{String(index + 1).padStart(2, "0")}</span>
              <span className="sv-order-name">
                {seatIdentity(seat.section_name, seat.row_label, seat.seat_number)}
                <span className="sv-muted sv-order-code">{seat.seat_code}</span>
              </span>
              <span className="sv-num">{formatMoney(seat.price_cents, booking.currency)}</span>
            </li>
          ))}
        </ul>
        <dl className="sv-totals">
          <div>
            <dt>Subtotal</dt>
            <dd className="sv-num">{formatMoney(booking.subtotal_cents, booking.currency)}</dd>
          </div>
          <div>
            <dt>Service fee</dt>
            <dd className="sv-num">{formatMoney(booking.fees_cents, booking.currency)}</dd>
          </div>
          <div className="sv-totals-grand">
            <dt>Total</dt>
            <dd className="sv-num">{formatMoney(booking.total_cents, booking.currency)}</dd>
          </div>
        </dl>

        <div className="sv-confirmation-actions">
          <Link to={`/events/${booking.event.slug}/explore`} className="sv-btn sv-btn--primary">
            Replay your view in 3D
          </Link>
          <Link to="/bookings" className="sv-btn sv-btn--ghost">
            All bookings
          </Link>
          {booking.status === "confirmed" && (
            <button type="button" className="sv-btn sv-btn--ghost" onClick={() => window.print()}>
              Print ticket
            </button>
          )}
          {booking.status === "confirmed" && !booking.checked_in_at && (
            <ConfirmButton
              label="Cancel booking"
              confirm="Yes, give up these seats"
              onConfirm={async () => {
                try {
                  setBooking(await api.cancelBooking(booking.reference, token));
                } catch (caught) {
                  setCancelError(caught instanceof ApiError ? caught.message : "Could not cancel. Try again.");
                }
              }}
            />
          )}
        </div>
        {cancelError && (
          <p className="sv-form-error" role="alert">
            {cancelError}
          </p>
        )}
        <p className="sv-provenance">
          Keep this reference. This is a demonstration booking: seats come from SeatVerse's own inventory and no
          real ticket was issued. Event date shown: {formatEventDate(booking.event.starts_at)}.
        </p>
      </section>
    </main>
  );
}
