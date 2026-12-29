import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { ConfirmButton } from "../components/ConfirmButton";
import { LoadingState } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatMoney, formatNumber } from "../lib/format";
import type { Desk, User } from "../lib/types";
import { useAuthStore } from "../store/auth";

const ROLES: User["role"][] = ["attendee", "organizer", "admin"];

export function DeskPage() {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [term, setTerm] = useState("");
  const [desk, setDesk] = useState<Desk | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = user?.role === "admin";
  const isStaff = isAdmin || user?.role === "organizer";

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  const load = useCallback(async () => {
    if (!user || !isStaff) return;
    try {
      setDesk(await api.desk(term, token));
      if (isAdmin) setUsers(await api.users(token));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "Couldn't load the box office.");
    }
  }, [user, token, term, isStaff, isAdmin, clearSession]);

  useEffect(() => {
    document.title = "Box office · SeatVerse 3D";
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user) return <Navigate to="/login?next=/manage/desk" replace />;
  if (!isStaff) return <Navigate to="/manage" replace />;

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That didn't work. Try again.");
    }
    await load();
  };

  return (
    <main className="sv-page sv-manage">
      <Link to="/manage" className="sv-backlink">
        ← Manage
      </Link>
      <header className="sv-page-head">
        <h1>Box office</h1>
      </header>
      {error && (
        <p className="sv-form-error" role="alert">
          {error}
        </p>
      )}
      {!desk ? (
        <LoadingState title="Counting the house…" />
      ) : (
        <>
          <dl className="sv-ledger">
            {desk.sales.map((row) => (
              <div key={row.title}>
                <dt>{row.title}</dt>
                <dd className="sv-num">{formatMoney(row.revenue_cents, row.currency)}</dd>
                <dd className="sv-muted">{formatNumber(row.tickets)} sold</dd>
                <dd className="sv-ledger-bar" aria-hidden="true">
                  <span style={{ width: `${(row.revenue_cents / Math.max(1, ...desk.sales.map((r) => r.revenue_cents))) * 100}%` }} />
                </dd>
              </div>
            ))}
          </dl>
          <input
            className="sv-desk-search"
            type="search"
            aria-label="Search bookings"
            placeholder="Reference, name, email or event"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <ul className="sv-manage-list">
            {desk.bookings.length === 0 && <li className="sv-muted">No bookings match.</li>}
            {desk.bookings.map((b) => (
              <li key={b.id} className="sv-manage-row">
                <div className="sv-manage-main">
                  <p className="sv-event-kicker">
                    {b.reference} · {b.status === "cancelled" ? "Cancelled" : b.checked_in_at ? "Inside" : "Due"}
                  </p>
                  <h3>{b.holder_name}</h3>
                  <p className="sv-muted">
                    {b.event.title} · {b.seats.map((s) => s.seat_code).join(", ")} · {b.holder_email}
                  </p>
                </div>
                <strong className="sv-num">{formatMoney(b.total_cents, b.currency)}</strong>
                {b.status === "confirmed" && !b.checked_in_at && (
                  <div className="sv-manage-buttons">
                    <button type="button" className="sv-btn sv-btn--primary sv-btn--small" onClick={() => void act(() => api.checkIn(b.reference, token))}>
                      Check in
                    </button>
                    <ConfirmButton small label="Cancel" confirm="Sure?" onConfirm={() => act(() => api.cancelBooking(b.reference, token))} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {isAdmin && (
            <section>
              <h2 className="sv-subhead">People</h2>
              <ul className="sv-manage-list">
                {users.map((person) => (
                  <li key={person.id} className="sv-manage-row">
                    <div className="sv-manage-main">
                      <h3>{person.display_name}</h3>
                      <p className="sv-muted">{person.email}</p>
                    </div>
                    <select
                      className="sv-desk-search"
                      aria-label={`Role for ${person.email}`}
                      value={person.role}
                      disabled={person.id === user?.id}
                      onChange={(e) => void act(() => api.setRole(person.id, e.target.value as User["role"], token))}
                    >
                      {ROLES.map((role) => (
                        <option key={role}>{role}</option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
