import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { EmptyState, LoadingState } from "../components/StateViews";
import { ApiError, api, createIdempotencyKey } from "../lib/api";
import { formatClock, formatEventDate, formatMoney, seatIdentity } from "../lib/format";
import { clearHold, confirmationKey, loadHold, saveHold, type StoredHold } from "../lib/hold";
import type { PaymentIntent } from "../lib/types";
import { useAuthStore } from "../store/auth";
import { useExploreStore } from "../store/explore";

export function CheckoutPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [hold] = useState<StoredHold | null>(() => loadHold());
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [releasePending, setReleasePending] = useState(() => hold?.releasePending ?? false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const [pendingRef, setPendingRef] = useState(hold?.sandboxRef);
  const [syncWarning, setSyncWarning] = useState(false);
  const [intentBusy, setIntentBusy] = useState(false);
  const confirmAttemptRef = useRef<{ holdKey: string; key: string } | null>(null);
  const intentAttemptRef = useRef<{ holdKey: string; key: string } | null>(null);

  useEffect(() => {
    document.title = "Checkout · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!pendingRef || !user) return;
    let cancelled = false;
    let timer: number;
    async function poll() {
      if (!pendingRef) return;
      try {
        const updated = await api.getPaymentIntent(pendingRef, token);
        if (cancelled) return;
        setSyncWarning(false);
        setIntent(updated);
        if (updated.status === "pending" || updated.status === "authorized" || updated.status === "refund_pending") {
          timer = window.setTimeout(poll, 1800);
          return;
        }
        setPendingRef(undefined);
        if (updated.status === "succeeded" && updated.booking_id) {
          clearHold();
          useExploreStore.getState().clearSelection();
          navigate("/bookings", { replace: true });
        } else if (updated.status === "failed") {
          setError(updated.failure_reason ?? "Payment intent failed.");
        }
      } catch {
        if (!cancelled) {
          setSyncWarning(true);
          timer = window.setTimeout(poll, 4000);
        }
      }
    }
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pendingRef, user, token, navigate]);

  if (!hold) {
    return (
      <main className="sv-page sv-util-page">
        <EmptyState
          title="Nothing is on hold"
          text="Holds last eight minutes. Choose seats in the 3D seat map to start a new one."
          action={
            <Link to="/events" className="sv-btn sv-btn--primary">
              Browse events
            </Link>
          }
        />
      </main>
    );
  }

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login?next=/checkout" replace />;
  }

  const remaining = Math.max(0, Math.floor((new Date(hold.expiresAt).getTime() - now) / 1000));
  const isExpired = expired || remaining <= 0;
  const subtotal = hold.seats.reduce((sum, seat) => sum + seat.priceCents, 0);
  const fees = 0;
  const total = subtotal + fees;
  const holdSignature = `${hold.eventId}:${hold.reservationIds.join(",")}:${hold.expiresAt}`;

  const confirm = async () => {
    if (!user || isExpired || busy || releasing || releasePending) return;
    if (!confirmAttemptRef.current || confirmAttemptRef.current.holdKey !== holdSignature) {
      confirmAttemptRef.current = { holdKey: holdSignature, key: confirmationKey(holdSignature, user.id, createIdempotencyKey) };
    }
    setBusy(true);
    setError(null);
    try {
      const booking = await api.confirmBooking(hold.reservationIds, token, confirmAttemptRef.current.key);
      clearHold();
      useExploreStore.getState().clearSelection();
      navigate(`/bookings/${booking.reference}`, { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "reservation_expired") {
        setExpired(true);
        setError(caught.message);
      } else if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        navigate("/login?next=/checkout", { replace: true });
      } else {
        setError(caught instanceof ApiError ? caught.message : "Could not confirm the booking. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const startPaymentIntent = async () => {
    if (!user || isExpired || busy || intentBusy || releasing || releasePending) return;
    if (!intentAttemptRef.current || intentAttemptRef.current.holdKey !== holdSignature) {
      intentAttemptRef.current = {
        holdKey: holdSignature,
        key: `intent:${confirmationKey(holdSignature, user.id, createIdempotencyKey)}`,
      };
    }
    setIntentBusy(true);
    setError(null);
    try {
      const created = await api.createPaymentIntent(hold.reservationIds, token, intentAttemptRef.current.key);
      saveHold({ ...hold, sandboxRef: created.intent_ref });
      setPendingRef(created.intent_ref);
      setIntent(created);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "reservation_expired") {
        setExpired(true);
        setError(caught.message);
      } else if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        navigate("/login?next=/checkout", { replace: true });
      } else {
        setError(caught instanceof ApiError ? caught.message : "Could not create payment intent. Try again.");
      }
    } finally {
      setIntentBusy(false);
    }
  };

  const release = async () => {
    if (!user || releasing || busy) return;
    setReleasing(true);
    setReleasePending(true);
    setError(null);
    saveHold({ ...hold, releasePending: true });
    try {
      const results = await Promise.allSettled(hold.reservationIds.map((id) => api.releaseReservation(id, token)));
      if (results.some((result) => result.status === "rejected")) {
        setError("Some seat releases could not be verified. Retry releasing the seats; your hold details are retained.");
        return;
      }
      clearHold();
      useExploreStore.getState().clearSelection();
      navigate(`/events/${hold.eventSlug}/explore`);
    } finally {
      setReleasing(false);
    }
  };

  return (
    <main className="sv-page sv-checkout">
      <Link to={`/events/${hold.eventSlug}/explore`} className="sv-backlink">
        ← Back to the seat map
      </Link>
      <header className="sv-page-head">
        <h1>Review your seats</h1>
        <p className="sv-lede">
          {hold.eventTitle} · {hold.venueName} · {formatEventDate(hold.startsAt)}
        </p>
        {(hold.showTime || hold.showLanguage || (hold.cinemaFormat && hold.cinemaFormat !== "standard")) && (
          <p className="sv-muted">3D preview: {[hold.showLanguage, hold.showTime, hold.cinemaFormat?.toUpperCase()].filter(Boolean).join(" · ")}. The ticket uses the event date and time shown above.</p>
        )}
      </header>

      <div className="sv-checkout-grid">
        <section aria-labelledby="held-seats-title">
          <h2 id="held-seats-title">Seats on hold</h2>
          <ul className="sv-order-list">
            {hold.seats.map((seat, index) => (
              <li key={seat.seatId}>
                <span className="sv-order-index sv-num">{String(index + 1).padStart(2, "0")}</span>
                <span className="sv-order-name">
                  {seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}
                  <span className="sv-muted sv-order-code">{seat.code}</span>
                </span>
                <span className="sv-num">{formatMoney(seat.priceCents, hold.currency)}</span>
              </li>
            ))}
          </ul>
          <dl className="sv-totals">
            <div>
              <dt>Subtotal</dt>
              <dd className="sv-num">{formatMoney(subtotal, hold.currency)}</dd>
            </div>
            <div>
              <dt>Service fee</dt>
              <dd className="sv-num">{formatMoney(fees, hold.currency)}</dd>
            </div>
            <div className="sv-totals-grand">
              <dt>Total due today</dt>
              <dd className="sv-num">{formatMoney(total, hold.currency)}</dd>
            </div>
          </dl>
        </section>

        <aside className="sv-checkout-side sv-panel" aria-labelledby="payment-title">
          <h2 id="payment-title">Payment</h2>
          <p className="sv-body-copy">
            This deployment uses the <strong>demo payment provider</strong>. Confirming approves the booking
            instantly and moves no money. No card details are requested, sent or stored.
          </p>
          {isExpired && !releasePending ? (
            <div className="sv-expired" role="alert">
              <p className="sv-expired-title">Your hold has expired</p>
              <p>{error ?? "Check the seat map for current availability."}</p>
              <Link to={`/events/${hold.eventSlug}/explore`} className="sv-btn sv-btn--primary sv-btn--block">
                Choose seats again
              </Link>
            </div>
          ) : (
            <>
              <div className="sv-timer" role="timer" aria-live="off">
                <span>Seats held for you for</span>
                <strong className="sv-num">{formatClock(remaining)}</strong>
              </div>
              {error && (
                <p className="sv-form-error" role="alert">
                  {error}
                </p>
              )}
              <button type="button" className="sv-btn sv-btn--primary sv-btn--block sv-btn--large" onClick={() => void confirm()} disabled={busy || intentBusy || releasing || releasePending || Boolean(pendingRef)}>
                {busy ? "Confirming…" : `Confirm booking · ${formatMoney(total, hold.currency)}`}
              </button>
              {syncWarning && <p role="alert">Unable to check payment status. Retrying automatically…</p>}
              {pendingRef && !intent ? <p role="status">Checking sandbox payment…</p> : intent ? (
                <div className="sv-body-copy" role="status" data-testid="payment-intent-status">
                  Sandbox · <code>{intent.intent_ref}</code>: <strong>{intent.status}</strong>
                  {pendingRef && <p>Waiting for the signed simulator response. No money will move.</p>}
                </div>
              ) : (
                <button type="button" className="sv-btn sv-btn--ghost sv-btn--block" onClick={() => void startPaymentIntent()} disabled={busy || intentBusy || releasing || releasePending}>
                  {intentBusy ? "Creating payment intent…" : "Create pending payment intent (sandbox)"}
                </button>
              )}
              <button type="button" className="sv-btn sv-btn--quiet sv-btn--block" onClick={() => void release()} disabled={releasing || busy || intentBusy}>
                {releasing ? "Releasing…" : releasePending ? "Retry releasing seats" : "Release these seats"}
              </button>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
