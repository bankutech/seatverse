import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { ErrorState, LoadingState } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatNumber } from "../lib/format";
import type { LayoutPreview, VenueDetail, VenueSummary } from "../lib/types";
import { useAuthStore } from "../store/auth";

const CATEGORIES = ["concert", "sport", "cinema", "theatre", "talk", "comedy", "other"];
const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AUD", "CAD"];

interface PriceRow {
  key: string;
  name: string;
  amount: string;
  color: string;
}

function toLocalInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultStart(): string {
  const date = new Date();
  date.setDate(date.getDate() + 21);
  date.setHours(19, 30, 0, 0);
  return toLocalInput(date);
}

export function EventComposerPage() {
  const navigate = useNavigate();
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearSession = useAuthStore((state) => state.clearSession);
  const isOrganizer = user?.role === "organizer" || user?.role === "admin";

  const [venues, setVenues] = useState<VenueSummary[] | null>(null);
  const [venue, setVenue] = useState<VenueDetail | null>(null);
  const [venueId, setVenueId] = useState<number | "">("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("concert");
  const [performer, setPerformer] = useState("");
  const [description, setDescription] = useState("");
  const [startsAt, setStartsAt] = useState(defaultStart);
  const [doorsAt, setDoorsAt] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [status, setStatus] = useState<"draft" | "published">("draft");
  const [layoutText, setLayoutText] = useState("{}");
  const [prices, setPrices] = useState<PriceRow[]>([
    { key: "premium", name: "Premium", amount: "90", color: "#E9A13B" },
    { key: "standard", name: "Standard", amount: "50", color: "#6FA8A0" },
  ]);
  const [preview, setPreview] = useState<LayoutPreview | null>(null);
  const [busy, setBusy] = useState<"" | "check" | "create">("");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Event composer · SeatVerse 3D";
  }, []);

  useEffect(() => {
    if (!user && !hydrated) void hydrate();
  }, [user, hydrated, hydrate]);

  useEffect(() => {
    if (!user || !isOrganizer) return;
    let cancelled = false;
    api
      .myVenues(token)
      .then((list) => {
        if (cancelled) return;
        setVenues(list);
        if (list[0]) setVenueId(list[0].id);
        else setVenues([]);
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          clearSession();
          return;
        }
        setLoadError(caught instanceof ApiError ? caught.message : "Could not load your venues.");
      });
    return () => {
      cancelled = true;
    };
  }, [user, token, isOrganizer, clearSession]);

  useEffect(() => {
    if (venueId === "" || !venues) {
      setVenue(null);
      return;
    }
    const summary = venues.find((item) => item.id === venueId);
    if (!summary) return;
    let cancelled = false;
    setPreview(null);
    api
      .getVenue(summary.slug)
      .then((detail) => {
        if (!cancelled) setVenue(detail);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof ApiError ? caught.message : "Could not load the venue.");
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, venues]);

  const tiersUsed = useMemo(() => {
    if (!preview) return [] as string[];
    const tiers = new Set<string>();
    for (const section of preview.sections) {
      const tier = (section as { tier?: unknown }).tier;
      if (typeof tier === "string") tiers.add(tier);
    }
    return Array.from(tiers).sort();
  }, [preview]);
  const missingTiers = preview ? tiersUsed.filter((tier) => !prices.some((row) => row.key === tier)) : [];

  const parseLayout = (): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(layoutText || "{}");
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setError("The layout override must be a JSON object, for example {}.");
        return null;
      }
      return parsed as Record<string, unknown>;
    } catch (caught) {
      setError(`The layout override is not valid JSON: ${(caught as Error).message}`);
      return null;
    }
  };

  const pricePayload = (): { key: string; name: string; price_cents: number; color: string; sort_order: number }[] | null => {
    const payload = [];
    for (let index = 0; index < prices.length; index += 1) {
      const row = prices[index];
      const key = row.key.trim();
      if (!/^[a-z0-9_]{1,24}$/.test(key)) {
        setError(`Price tier key “${row.key}” must use lowercase letters, digits or underscores.`);
        return null;
      }
      const amount = Number(row.amount);
      if (!Number.isFinite(amount) || amount < 0) {
        setError(`Price for “${row.name || key}” must be a number of 0 or more.`);
        return null;
      }
      payload.push({ key, name: row.name.trim() || key, price_cents: Math.round(amount * 100), color: row.color, sort_order: index });
    }
    if (new Set(payload.map((item) => item.key)).size !== payload.length) {
      setError("Price tier keys must be unique.");
      return null;
    }
    return payload;
  };

  const checkLayout = async () => {
    if (!user || !venue) return;
    setError(null);
    const layout = parseLayout();
    if (layout === null) return;
    setBusy("check");
    try {
      const result = await api.previewVenue(venue.config, layout, token);
      setPreview(result);
    } catch (caught) {
      setPreview(null);
      if (caught instanceof ApiError && caught.status === 401) {
        clearSession();
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "Could not check this layout.");
    } finally {
      setBusy("");
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setError(null);
    const layout = parseLayout();
    if (layout === null) return;
    const categories = pricePayload();
    if (categories === null) return;
    if (!venueId) {
      setError("Choose a venue for this event.");
      return;
    }
    if (!startsAt) {
      setError("Choose a start date and time.");
      return;
    }
    const starts = new Date(startsAt);
    if (Number.isNaN(starts.getTime())) {
      setError("The start date and time is not valid.");
      return;
    }
    const doors = doorsAt ? new Date(doorsAt) : null;
    if (doors && doors.getTime() > starts.getTime()) {
      setError("Doors must open before the event starts.");
      return;
    }
    setBusy("create");
    try {
      const created = await api.createEvent(
        {
          venue_id: venueId,
          title: title.trim(),
          category,
          performer: performer.trim(),
          description: description.trim(),
          starts_at: starts.toISOString(),
          doors_open_at: doors ? doors.toISOString() : null,
          currency,
          layout,
          price_categories: categories,
          status,
        },
        token,
      );
      navigate("/manage", {
        state: {
          flash: `Event “${created.title}” created with ${formatNumber(created.stats.total)} seats${
            created.status === "draft" ? " as a draft." : " and published."
          }`,
        },
      });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the event.");
    } finally {
      setBusy("");
    }
  };

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking your session…" />
      </main>
    );
  }

  if (!user || !isOrganizer) {
    return (
      <main className="sv-page sv-util-page">
        <ErrorState
          title="Organizer access required"
          message="The event composer is available to organizer accounts. Sign in with the demonstration organizer to try it."
          action={
            <Link to="/login?next=/manage/events/new" className="sv-btn sv-btn--primary">
              Sign in as organizer
            </Link>
          }
        />
      </main>
    );
  }

  return (
    <main className="sv-page sv-builder">
      <Link to="/manage" className="sv-backlink">
        ← Manage
      </Link>
      <header className="sv-page-head">
        <h1>Compose an event</h1>
        <p className="sv-lede">
          An event borrows a venue model, can override its stage, screens or sections in a layout JSON, and gets
          its own price tiers and seat inventory.
        </p>
      </header>

      {loadError ? (
        <ErrorState title="Venues unavailable" message={loadError} />
      ) : venues !== null && venues.length === 0 ? (
        <ErrorState
          title="You need a venue first"
          message="Create a venue in the venue builder, then come back to compose an event on it."
          action={
            <Link to="/manage/venues/new" className="sv-btn sv-btn--primary">
              Open the venue builder
            </Link>
          }
        />
      ) : (
        <form className="sv-composer" onSubmit={submit}>
          <div className="sv-composer-grid">
            <section className="sv-builder-form" aria-label="Event details">
              <h2 className="sv-subhead">Event</h2>
              <label className="sv-field">
                <span>Venue</span>
                <select value={venueId} onChange={(event) => setVenueId(Number(event.target.value))}>
                  {(venues ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} — {formatNumber(item.capacity)} seats
                    </option>
                  ))}
                </select>
              </label>
              <div className="sv-field-row">
                <label className="sv-field sv-field--grow">
                  <span>Title</span>
                  <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Midnight Sessions" maxLength={160} required minLength={2} />
                </label>
                <label className="sv-field">
                  <span>Category</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    {CATEGORIES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="sv-field">
                <span>Performer or company</span>
                <input value={performer} onChange={(event) => setPerformer(event.target.value)} maxLength={120} placeholder="Who is on stage" />
              </label>
              <label className="sv-field">
                <span>Description</span>
                <textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} placeholder="What should the audience know?" />
              </label>
              <div className="sv-field-row">
                <label className="sv-field sv-field--grow">
                  <span>Starts</span>
                  <input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required />
                </label>
                <label className="sv-field sv-field--grow">
                  <span>Doors open (optional)</span>
                  <input type="datetime-local" value={doorsAt} onChange={(event) => setDoorsAt(event.target.value)} />
                </label>
              </div>
              <div className="sv-field-row">
                <label className="sv-field">
                  <span>Currency</span>
                  <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                    {CURRENCIES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sv-field">
                  <span>Status</span>
                  <select value={status} onChange={(event) => setStatus(event.target.value as "draft" | "published")}>
                    <option value="draft">Draft — hidden from the public</option>
                    <option value="published">Published — on sale</option>
                  </select>
                </label>
              </div>

              <h2 className="sv-subhead">Price tiers</h2>
              <p className="sv-muted sv-small">
                Each seat's price comes from its section's tier. Tier keys must match the section tiers in the venue
                model (for example <code>premium</code>, <code>standard</code>, <code>value</code>).
              </p>
              <ul className="sv-price-rows">
                {prices.map((row, index) => (
                  <li key={index} className="sv-price-row">
                    <input
                      aria-label="Tier key"
                      value={row.key}
                      onChange={(event) => setPrices(prices.map((item, i) => (i === index ? { ...item, key: event.target.value } : item)))}
                      placeholder="key"
                      maxLength={24}
                    />
                    <input
                      aria-label="Tier name"
                      value={row.name}
                      onChange={(event) => setPrices(prices.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)))}
                      placeholder="Display name"
                      maxLength={60}
                    />
                    <input
                      aria-label="Price"
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.amount}
                      onChange={(event) => setPrices(prices.map((item, i) => (i === index ? { ...item, amount: event.target.value } : item)))}
                      placeholder="0.00"
                    />
                    <input
                      aria-label="Tier colour"
                      type="color"
                      value={row.color}
                      onChange={(event) => setPrices(prices.map((item, i) => (i === index ? { ...item, color: event.target.value } : item)))}
                    />
                    <button
                      type="button"
                      className="sv-icon-btn"
                      aria-label={`Remove tier ${row.name || row.key}`}
                      onClick={() => setPrices(prices.filter((_, i) => i !== index))}
                      disabled={prices.length <= 1}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="sv-btn sv-btn--quiet sv-btn--small"
                onClick={() => setPrices([...prices, { key: "", name: "", amount: "0", color: "#7C8FA6" }])}
                disabled={prices.length >= 8}
              >
                Add a price tier
              </button>

              <h2 className="sv-subhead">Layout override (optional)</h2>
              <p className="sv-muted sv-small">
                JSON merged over the venue model for this event only. Supported keys: <code>stage</code>,{" "}
                <code>field</code>, <code>screens</code>, <code>disabled_sections</code>, <code>tier_overrides</code>,{" "}
                <code>extra_sections</code>, <code>holdbacks</code>.
              </p>
              <label className="sv-field">
                <span className="sv-sr-only">Layout override JSON</span>
                <textarea className="sv-code" rows={7} spellCheck={false} value={layoutText} onChange={(event) => setLayoutText(event.target.value)} />
              </label>
            </section>

            <aside className="sv-builder-preview" aria-label="Layout check">
              <h2 className="sv-subhead">Check before you save</h2>
              <p className="sv-muted sv-small">
                Generates the seat layout and sightlines for this venue and override without saving anything.
              </p>
              <button type="button" className="sv-btn sv-btn--ghost" onClick={() => void checkLayout()} disabled={busy !== "" || !venue}>
                {busy === "check" ? "Checking…" : "Check layout and inventory"}
              </button>
              {preview && (
                <div className="sv-check-result" role="status">
                  <p className="sv-check-big sv-num">{formatNumber(preview.total_seats)} seats</p>
                  <p className="sv-muted">
                    {preview.sections.length} sections · {formatNumber(preview.accessible_seats)} accessible seats
                  </p>
                  <p className="sv-muted">
                    Tiers used by sections: <strong>{tiersUsed.join(", ") || "none"}</strong>
                  </p>
                  {missingTiers.length > 0 ? (
                    <p className="sv-form-error" role="alert">
                      Add price tiers for: {missingTiers.join(", ")}. Otherwise saving will fail.
                    </p>
                  ) : (
                    <p className="sv-ok">Every section tier has a price tier.</p>
                  )}
                </div>
              )}
            </aside>
          </div>

          {error && (
            <p className="sv-form-error" role="alert">
              {error}
            </p>
          )}
          <div className="sv-builder-actions">
            <Link to="/manage" className="sv-btn sv-btn--quiet">
              Cancel
            </Link>
            <button type="submit" className="sv-btn sv-btn--primary" disabled={busy !== ""}>
              {busy === "create" ? "Generating seats and saving…" : "Create event"}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
