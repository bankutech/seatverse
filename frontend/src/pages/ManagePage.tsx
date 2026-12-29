import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { ConfirmButton } from "../components/ConfirmButton";
import { EmptyState, LoadingState } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatEventDate, formatNumber, formatShortDate, venueTypeLabel } from "../lib/format";
import type { EventSummary, User, VenueSummary } from "../lib/types";
import { useAuthStore } from "../store/auth";

const STATUS_LABEL: Record<string, string> = { published: "Published", draft: "Draft", cancelled: "Cancelled" };
const ROLES: User["role"][] = ["attendee", "organizer", "admin"];

export function ManagePage() {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const location = useLocation();
  const flashFromNav = (location.state as { flash?: string } | null)?.flash ?? null;
  const [flash, setFlash] = useState<string | null>(flashFromNav);
  const [error, setError] = useState<string | null>(null);
  const [venues, setVenues] = useState<VenueSummary[] | null>(null);
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [users, setUsers] = useState<User[] | null>(null);
  const [busyEvent, setBusyEvent] = useState<number | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  const isAdmin = user?.role === "admin";
  const isOrganizer = user?.role === "organizer" || isAdmin;

  useEffect(() => {
    document.title = "Manage · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  const load = useCallback(async () => {
    if (!user || !isOrganizer) return;
    setError(null);
    try {
      const [venueList, eventList, userList] = await Promise.all([
        api.myVenues(token),
        api.myEvents(token),
        isAdmin ? api.users(token) : Promise.resolve(null),
      ]);
      setVenues(venueList);
      setEvents(eventList);
      setUsers(userList);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "Could not load your venues and events.");
    }
  }, [user, token, isOrganizer, isAdmin, clearSession]);

  useEffect(() => {
    void load();
  }, [load]);

  const runEventAction = async (eventId: number, action: () => Promise<unknown>, successMessage: string) => {
    setBusyEvent(eventId);
    setError(null);
    setFlash(null);
    try {
      await action();
      setFlash(successMessage);
      await load();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "The action failed. Try again.");
    } finally {
      setBusyEvent(null);
    }
  };

  const updateUserRole = async (person: User, nextRole: User["role"]) => {
    if (nextRole === person.role) return;
    setBusyUserId(person.id);
    setError(null);
    setFlash(null);
    try {
      const updated = await api.setRole(person.id, nextRole, token);
      setUsers((current) => (current ? current.map((item) => (item.id === updated.id ? updated : item)) : current));
      setFlash(`Updated ${updated.email} to ${updated.role}.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "Could not update that user's role.");
    } finally {
      setBusyUserId(null);
    }
  };

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="sv-page sv-util-page">
        <EmptyState
          title="Sign in to manage venues and events"
          text="Organizer tools are protected. Use the demonstration organizer account to explore them locally."
          action={
            <Link to="/login?next=/manage" className="sv-btn sv-btn--primary">
              Sign in
            </Link>
          }
        />
      </main>
    );
  }

  if (!isOrganizer) {
    return (
      <main className="sv-page sv-util-page">
        <EmptyState
          title="Organizer access required"
          text={`You are signed in as an attendee (${user.email}). Sign out and sign in with the demonstration organizer account to create venues and events.`}
          action={
            <Link to="/events" className="sv-btn sv-btn--ghost">
              Browse events instead
            </Link>
          }
        />
      </main>
    );
  }

  return (
    <main className="sv-page sv-manage">
      <header className="sv-page-head sv-manage-head">
        <div>
          <h1>Manage</h1>
          <p className="sv-lede">Create venues from the universal schema, compose events on top of them and control what is on sale.</p>
        </div>
        <div className="sv-manage-actions">
          <Link to="/manage/desk" className="sv-btn sv-btn--ghost">
            Box office
          </Link>
          <Link to="/manage/venues/new" className="sv-btn sv-btn--ghost">
            New venue
          </Link>
          <Link to="/manage/events/new" className="sv-btn sv-btn--primary">
            New event
          </Link>
        </div>
      </header>

      {flash && (
        <p className="sv-flash" role="status">
          {flash}
        </p>
      )}
      {error && (
        <p className="sv-form-error" role="alert">
          {error}
        </p>
      )}

      <section aria-labelledby="manage-events-title">
        <h2 id="manage-events-title" className="sv-subhead">
          Your events
        </h2>
        {events === null ? (
          <LoadingState title="Loading your events…" />
        ) : events.length === 0 ? (
          <EmptyState
            title="No events yet"
            text="Create an event on one of your venues. Seat inventory is generated automatically from the venue model."
            action={
              <Link to="/manage/events/new" className="sv-btn sv-btn--primary">
                Compose an event
              </Link>
            }
          />
        ) : (
          <ul className="sv-manage-list">
            {events.map((event) => {
              const busy = busyEvent === event.id;
              return (
                <li key={event.id} className="sv-manage-row">
                  <div className="sv-manage-main">
                    <p className="sv-event-kicker">
                      {event.venue.name}, {event.venue.city} · {formatEventDate(event.starts_at)}
                    </p>
                    <h3>{event.title}</h3>
                    <p className="sv-muted sv-num">
                      {formatNumber(event.seats_available)} available · {formatNumber(event.seats_total)} seats · v{event.inventory_version}
                    </p>
                  </div>
                  <span className={`sv-status sv-status--${event.status === "published" ? "selected" : "reserved"}`}>
                    {STATUS_LABEL[event.status] ?? event.status}
                  </span>
                  <div className="sv-manage-buttons">
                    <Link to={`/events/${event.slug}/explore`} className="sv-btn sv-btn--quiet sv-btn--small">
                      Open 3D map
                    </Link>
                    <button
                      type="button"
                      className="sv-btn sv-btn--ghost sv-btn--small"
                      disabled={busy || event.status === "cancelled"}
                      onClick={() =>
                        void runEventAction(
                          event.id,
                          () => api.setEventStatus(event.id, event.status === "published" ? "draft" : "published", token),
                          event.status === "published" ? `“${event.title}” is now a draft and off sale.` : `“${event.title}” is now published.`,
                        )
                      }
                    >
                      {event.status === "published" ? "Unpublish" : "Publish"}
                    </button>
                    <button
                      type="button"
                      className="sv-btn sv-btn--ghost sv-btn--small"
                      disabled={busy}
                      title="Rebuild seat inventory from the current venue model. Only possible before any hold or sale."
                      onClick={() =>
                        void runEventAction(
                          event.id,
                          () => api.regenerateInventory(event.id, token),
                          `Inventory rebuilt for “${event.title}”.`,
                        )
                      }
                    >
                      Rebuild seats
                    </button>
                    {event.status !== "cancelled" && (
                      <ConfirmButton
                        small
                        label="Cancel event"
                        confirm="Void every ticket?"
                        onConfirm={() =>
                          runEventAction(event.id, () => api.setEventStatus(event.id, "cancelled", token), `“${event.title}” is cancelled and its bookings are void.`)
                        }
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="manage-venues-title">
        <h2 id="manage-venues-title" className="sv-subhead">
          Your venues
        </h2>
        {venues === null ? (
          <LoadingState title="Loading your venues…" />
        ) : venues.length === 0 ? (
          <EmptyState
            title="No venues yet"
            text="Build a venue from a configuration, preview it in 3D, then attach events to it."
            action={
              <Link to="/manage/venues/new" className="sv-btn sv-btn--primary">
                Open the venue builder
              </Link>
            }
          />
        ) : (
          <ul className="sv-manage-list">
            {venues.map((venue) => (
              <li key={venue.id} className="sv-manage-row">
                <div className="sv-manage-main">
                  <p className="sv-event-kicker">
                    {venueTypeLabel(venue.venue_type)} · {venue.city}, {venue.country}
                  </p>
                  <h3>{venue.name}</h3>
                  <p className="sv-muted sv-num">
                    {formatNumber(venue.capacity)} seats · {venue.event_count} published {venue.event_count === 1 ? "event" : "events"} · /{venue.slug}
                  </p>
                </div>
                <div className="sv-manage-buttons">
                  <Link to={`/events?venue=${venue.slug}`} className="sv-btn sv-btn--quiet sv-btn--small">
                    View public page
                  </Link>
                  <Link to={`/manage/venues/new?from=${venue.slug}`} className="sv-btn sv-btn--ghost sv-btn--small">
                    Copy into builder
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isAdmin && (
        <section aria-labelledby="manage-users-title">
          <h2 id="manage-users-title" className="sv-subhead">
            Users &amp; role management
          </h2>
          {users === null ? (
            <LoadingState title="Loading users…" />
          ) : users.length === 0 ? (
            <EmptyState title="No users found" text="Registered accounts appear here." />
          ) : (
            <div className="sv-admin-table-wrap">
              <table className="sv-admin-table" aria-label="Users and roles">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Email</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((person) => {
                    const isSelf = person.id === user.id;
                    const busy = busyUserId === person.id;
                    return (
                      <tr key={person.id}>
                        <td>
                          <strong>{person.display_name}</strong>
                          {isSelf && (
                            <>
                              {" "}
                              <span className="sv-badge">You</span>
                            </>
                          )}
                        </td>
                        <td>{person.email}</td>
                        <td className="sv-num">{formatShortDate(person.created_at)}</td>
                        <td>
                          <select
                            className="sv-admin-role-select"
                            aria-label={`Role for ${person.email}`}
                            value={person.role}
                            disabled={isSelf || busy}
                            title={isSelf ? "You cannot change your own role" : `Change role for ${person.email}`}
                            onChange={(event) => void updateUserRole(person, event.target.value as User["role"])}
                          >
                            {ROLES.map((role) => (
                              <option key={role} value={role}>
                                {role}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
