import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { ErrorState, LoadingState, Spinner } from "../components/StateViews";
import { ApiError, api } from "../lib/api";
import { formatNumber } from "../lib/format";
import type { LayoutPreview, Seat, SectionSpec, StageSpec, VenueConfig, VenueDetail, VenueSummary } from "../lib/types";
import { useAuthStore } from "../store/auth";
import { VenueCanvas } from "../three/VenueCanvas";
import { VenueScene } from "../three/VenueScene";
import { cinemaAuditoriumTemplates } from "../venue-engine/cinemaFormats";

const CINEMA_TEMPLATES = cinemaAuditoriumTemplates();

const VENUE_TYPES = ["arena", "stadium", "cinema", "theatre", "auditorium", "hall", "custom"];
const ENCLOSURE_SHAPES: VenueConfig["enclosure"]["shape"][] = ["oval", "rect", "bowl"];
const STAGE_SHAPES: StageSpec["shape"][] = ["rect", "round", "thrust"];
const COMMON_TIERS = ["premium", "plus", "standard", "value", "vip", "balcony"];
const PREVIEW_CATEGORIES = [{ key: "preview", name: "Preview", price_cents: 0, color: "#6FA8A0", sort_order: 0 }];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 78);
}

function previewSeats(preview: LayoutPreview): Seat[] {
  return preview.sample_seats.map((seat, index) => ({
    id: index + 1,
    code: seat.code,
    section: seat.section_code,
    sectionName: seat.section_name,
    level: seat.level_id,
    tier: seat.tier,
    row: seat.row_index,
    rowLabel: seat.row_label,
    number: seat.seat_number,
    x: seat.x,
    y: seat.y,
    z: seat.z,
    rotY: seat.rot_y,
    elevation: seat.elevation,
    priceKey: "preview",
    priceCents: 0,
    status: "available",
    accessible: seat.accessible,
    sightline: null,
  }));
}

function cloneConfig(config: VenueConfig): VenueConfig {
  if (typeof structuredClone === "function") return structuredClone(config);
  return JSON.parse(JSON.stringify(config)) as VenueConfig;
}

function parseVenueJson(text: string): { config: VenueConfig | null; error: string | null } {
  if (!text.trim()) return { config: null, error: "Configuration JSON is empty." };
  try {
    const parsed = JSON.parse(text) as Partial<VenueConfig> | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { config: null, error: "Configuration must be a JSON object." };
    }
    if (!parsed.enclosure || typeof parsed.enclosure !== "object" || !Array.isArray(parsed.levels)) {
      return { config: null, error: "Configuration must define enclosure and levels." };
    }
    return { config: parsed as VenueConfig, error: null };
  } catch (caught) {
    return { config: null, error: (caught as Error).message };
  }
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeHexColor(value: string, fallback = "#162026"): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

function nextSectionCode(config: VenueConfig): string {
  const used = new Set<string>();
  for (const level of config.levels) {
    for (const section of level.sections) used.add(section.code.toUpperCase());
  }
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `S${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `S${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function VenueBuilderPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const hydrated = useAuthStore((state) => state.hydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const isOrganizer = user?.role === "organizer" || user?.role === "admin";

  const [sources, setSources] = useState<VenueSummary[]>([]);
  const [sourceSlug, setSourceSlug] = useState("");
  const [form, setForm] = useState({ name: "", slug: "", city: "", country: "", venue_type: "arena", description: "" });
  const [editorMode, setEditorMode] = useState<"visual" | "json">("visual");
  const [configText, setConfigText] = useState("");
  const [preview, setPreview] = useState<LayoutPreview | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [busy, setBusy] = useState<"" | "preview" | "create">("");
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [expandedGeometry, setExpandedGeometry] = useState<Record<string, boolean>>({});
  const previewSeqRef = useRef(0);
  const lastPreviewedJsonRef = useRef("");
  const debounceTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!hydrated) {
      void hydrate();
    }
  }, [hydrated, hydrate]);

  const executePreview = useCallback(
    async (config: unknown, options: { explicit?: boolean } = {}) => {
      const authState = useAuthStore.getState();
      if (!authState.user && !authState.token) return;
      const reqId = ++previewSeqRef.current;
      if (options.explicit) setBusy("preview");
      else setAutoSyncing(true);
      try {
        const result = await api.previewVenue(config, {}, authState.token);
        if (reqId !== previewSeqRef.current) return;
        setPreview(result);
        setError(null);
      } catch (caught) {
        if (reqId !== previewSeqRef.current) return;
        if (options.explicit) setPreview(null);
        setError(caught instanceof ApiError ? caught.message : "Could not preview this configuration.");
      } finally {
        if (reqId === previewSeqRef.current) {
          if (options.explicit) setBusy("");
          setAutoSyncing(false);
        }
      }
    },
    [],
  );

  const loadSource = useCallback(async (slug: string) => {
    setSourceLoading(true);
    setSourceError(null);
    setError(null);
    lastPreviewedJsonRef.current = "";
    try {
      const venue: VenueDetail = await api.getVenue(slug);
      const serialized = JSON.stringify(venue.config, null, 2);
      setConfigText(serialized);
      setForm((current) => ({ ...current, venue_type: venue.venue_type }));
      setPreview(null);
      setExpandedGeometry({});
    } catch (caught) {
      setSourceError(caught instanceof ApiError ? caught.message : "Could not load the source venue.");
    } finally {
      setSourceLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "Venue builder · SeatVerse 3D";
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .listVenues()
      .then((list) => {
        if (cancelled) return;
        setSources(list);
        const requested = params.get("from");
        const preferred = list.find((venue) => venue.slug === requested) ?? list.find((venue) => venue.slug === "aurora-arena") ?? list[0];
        if (preferred) {
          setSourceSlug(preferred.slug);
          void loadSource(preferred.slug);
        }
      })
      .catch((caught) => {
        if (!cancelled) setSourceError(caught instanceof Error ? caught.message : "Could not load venues.");
      });
    return () => {
      cancelled = true;
    };
  }, [params, loadSource]);

  const parsed = useMemo(() => parseVenueJson(configText), [configText]);

  // Live debounced 3D preview synchronization whenever the config changes cleanly.
  useEffect(() => {
    if ((!user && !token) || !isOrganizer || sourceLoading || !parsed.config) return;
    if (configText === lastPreviewedJsonRef.current) return;
    const isInitialLoad = lastPreviewedJsonRef.current === "";
    const delay = isInitialLoad ? 0 : 380;
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = undefined;
      lastPreviewedJsonRef.current = configText;
      void executePreview(parsed.config, { explicit: false });
    }, delay);
    return () => {
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
      }
    };
  }, [configText, parsed.config, user, token, isOrganizer, sourceLoading, executePreview]);

  const applyVisualUpdate = useCallback(
    (updater: (draft: VenueConfig) => void) => {
      if (!parsed.config) return;
      const next = cloneConfig(parsed.config);
      updater(next);
      next.dimensions = {
        width: Number((next.enclosure.half_width * 2).toFixed(2)),
        depth: Number((next.enclosure.half_depth * 2).toFixed(2)),
        height: Number(
          Math.max(next.enclosure.wall_height, next.enclosure.roof ? next.enclosure.roof_height : next.enclosure.wall_height).toFixed(2),
        ),
      };
      setError(null);
      setConfigText(JSON.stringify(next, null, 2));
    },
    [parsed.config],
  );

  const parseConfig = (): unknown | null => {
    try {
      return JSON.parse(configText);
    } catch (caught) {
      setError(`The configuration is not valid JSON: ${(caught as Error).message}`);
      return null;
    }
  };

  const runPreview = async () => {
    if (!user && !token) return;
    setError(null);
    const config = parseConfig();
    if (config === null) return;
    if (debounceTimerRef.current !== undefined) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = undefined;
    }
    lastPreviewedJsonRef.current = configText;
    await executePreview(config, { explicit: true });
  };

  const createVenue = async () => {
    if (!user && !token) return;
    setError(null);
    const config = parseConfig();
    if (config === null) return;
    const slug = (form.slug || slugify(form.name)).trim();
    if (!/^[a-z0-9][a-z0-9-]{1,78}$/.test(slug)) {
      setError("Use a slug of lowercase letters, digits and hyphens (at least 2 characters).");
      return;
    }
    if (form.name.trim().length < 2) {
      setError("Give the venue a name (at least 2 characters).");
      return;
    }
    setBusy("create");
    try {
      const venue = await api.createVenue(
        {
          slug,
          name: form.name.trim(),
          city: form.city.trim() || "Unspecified",
          country: form.country.trim() || "Unspecified",
          venue_type: form.venue_type,
          description: form.description.trim(),
          config,
        },
        token,
      );
      navigate("/manage", { state: { flash: `Venue “${venue.name}” created with ${formatNumber(venue.capacity)} seats.` } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the venue.");
    } finally {
      setBusy("");
    }
  };

  const seats = useMemo(() => (preview ? previewSeats(preview) : []), [preview]);
  const visualConfig = parsed.config;
  const configuredSeatsCount = useMemo(() => {
    if (!visualConfig) return 0;
    let total = 0;
    for (const level of visualConfig.levels) {
      for (const section of level.sections) {
        if (!section.disabled) total += (section.rows || 0) * (section.seats_per_row || 0);
      }
    }
    return total;
  }, [visualConfig]);

  if (!user && !hydrated) {
    return (
      <main className="sv-page sv-util-page">
        <LoadingState title="Checking organizer access…" />
      </main>
    );
  }

  if (!user || !isOrganizer) {
    return (
      <main className="sv-page sv-util-page">
        <ErrorState
          title="Organizer access required"
          message="The venue builder is available to organizer accounts. Sign in with the demonstration organizer to try it."
          action={
            <Link to="/login?next=/manage/venues/new" className="sv-btn sv-btn--primary">
              Sign in as organizer
            </Link>
          }
        />
      </main>
    );
  }

  const updateSection = (levelIndex: number, sectionIndex: number, mutate: (section: SectionSpec) => void) => {
    applyVisualUpdate((draft) => {
      const target = draft.levels[levelIndex]?.sections[sectionIndex];
      if (!target) return;
      mutate(target);
    });
  };

  return (
    <main className="sv-page sv-builder">
      <Link to="/manage" className="sv-backlink">
        ← Manage
      </Link>
      <header className="sv-page-head">
        <h1>Venue builder</h1>
        <p className="sv-lede">
          Start from an existing venue, adjust dimensions, stage and seating sections visually or edit the JSON
          directly. Every edit stays synced with the 3D preview.
        </p>
      </header>

      <div className="sv-builder-grid">
        <section className="sv-builder-form" aria-label="Venue details">
          <label className="sv-field">
            <span>Start from an existing venue</span>
            <select
              value={sourceSlug}
              onChange={(event) => {
                setSourceSlug(event.target.value);
                void loadSource(event.target.value);
              }}
            >
              {sources.map((venue) => (
                <option key={venue.slug} value={venue.slug}>
                  {venue.name} ({formatNumber(venue.capacity)} seats)
                </option>
              ))}
            </select>
          </label>

          {form.venue_type === "cinema" && (
            <div className="sv-builder-card">
              <div className="sv-builder-card-head">
                <h2>Cinema auditorium category presets</h2>
                <span className="sv-muted sv-small">Full geometry + screens + seating</span>
              </div>
              <div className="sv-ladder-pills">
                {CINEMA_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    className="sv-filter-chip"
                    title={tpl.summary}
                    onClick={() => {
                      lastPreviewedJsonRef.current = "";
                      setConfigText(JSON.stringify(tpl.config, null, 2));
                      setForm((current) => ({
                        ...current,
                        venue_type: "cinema",
                        description: current.description || tpl.summary,
                      }));
                    }}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="sv-field-row">
            <label className="sv-field">
              <span>Venue name</span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value, slug: form.slug || slugify(event.target.value) })}
                placeholder="Harbour Hall"
                maxLength={120}
              />
            </label>
            <label className="sv-field">
              <span>Slug</span>
              <input value={form.slug} onChange={(event) => setForm({ ...form, slug: slugify(event.target.value) })} placeholder="harbour-hall" maxLength={79} />
            </label>
          </div>
          <div className="sv-field-row">
            <label className="sv-field">
              <span>City</span>
              <input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} placeholder="Rotterdam" maxLength={80} />
            </label>
            <label className="sv-field">
              <span>Country</span>
              <input value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} placeholder="Netherlands" maxLength={80} />
            </label>
            <label className="sv-field">
              <span>Type</span>
              <select value={form.venue_type} onChange={(event) => setForm({ ...form, venue_type: event.target.value })}>
                {VENUE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="sv-field">
            <span>Description</span>
            <textarea rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={2000} placeholder="One or two sentences about the room." />
          </label>

          <div className="sv-tabs sv-builder-tabs" role="tablist" aria-label="Venue configuration editor mode">
            <button
              type="button"
              role="tab"
              aria-selected={editorMode === "visual"}
              className={`sv-tab${editorMode === "visual" ? " is-active" : ""}`}
              onClick={() => setEditorMode("visual")}
            >
              Visual editor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={editorMode === "json"}
              className={`sv-tab${editorMode === "json" ? " is-active" : ""}`}
              onClick={() => setEditorMode("json")}
            >
              Advanced JSON
            </button>
          </div>

          {editorMode === "visual" && (
            <div className="sv-visual-builder" data-testid="visual-venue-editor">
              {!visualConfig ? (
                <div className="sv-builder-card sv-builder-parse-warn" role="status">
                  <p className="sv-state-title">Visual editor paused</p>
                  <p className="sv-muted sv-small">
                    Fix the JSON syntax below ({parsed.error ?? "invalid schema"}) to resume visual editing.
                  </p>
                </div>
              ) : (
                <>
                  {/* Enclosure & shell dimensions */}
                  <div className="sv-builder-card">
                    <div className="sv-builder-card-head">
                      <h2>Venue dimensions &amp; shell</h2>
                      <span className="sv-muted sv-small sv-num">
                        {(visualConfig.enclosure.half_width * 2).toFixed(0)} × {(visualConfig.enclosure.half_depth * 2).toFixed(0)} m
                      </span>
                    </div>
                    <div className="sv-field-row">
                      <label className="sv-field">
                        <span>Enclosure shape</span>
                        <select
                          value={visualConfig.enclosure.shape}
                          onChange={(event) =>
                            applyVisualUpdate((draft) => {
                              draft.enclosure.shape = event.target.value as VenueConfig["enclosure"]["shape"];
                            })
                          }
                        >
                          {ENCLOSURE_SHAPES.map((shape) => (
                            <option key={shape} value={shape}>
                              {shape}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sv-field">
                        <span>Shell colour</span>
                        <div className="sv-color-field">
                          <input
                            type="color"
                            aria-label="Shell colour picker"
                            value={sanitizeHexColor(visualConfig.enclosure.shell_color)}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.shell_color = event.target.value;
                              })
                            }
                          />
                          <input
                            type="text"
                            aria-label="Shell colour hex"
                            value={visualConfig.enclosure.shell_color}
                            maxLength={7}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.shell_color = event.target.value;
                              })
                            }
                          />
                        </div>
                      </label>
                    </div>

                    <div className="sv-range-grid">
                      <label className="sv-field sv-range-field">
                        <span className="sv-range-label">
                          <span>Half width (m)</span>
                          <strong className="sv-num">{visualConfig.enclosure.half_width} m</strong>
                        </span>
                        <div className="sv-range-inputs">
                          <input
                            type="range"
                            min={6}
                            max={180}
                            step={0.5}
                            aria-label="Enclosure half width slider"
                            value={clampNumber(visualConfig.enclosure.half_width, 6, 180, 40)}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.half_width = Number(event.target.value);
                              })
                            }
                          />
                          <input
                            type="number"
                            min={1}
                            max={250}
                            step={0.5}
                            aria-label="Enclosure half width"
                            value={visualConfig.enclosure.half_width}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.half_width = clampNumber(Number(event.target.value), 1, 250, draft.enclosure.half_width);
                              })
                            }
                          />
                        </div>
                      </label>

                      <label className="sv-field sv-range-field">
                        <span className="sv-range-label">
                          <span>Half depth (m)</span>
                          <strong className="sv-num">{visualConfig.enclosure.half_depth} m</strong>
                        </span>
                        <div className="sv-range-inputs">
                          <input
                            type="range"
                            min={6}
                            max={180}
                            step={0.5}
                            aria-label="Enclosure half depth slider"
                            value={clampNumber(visualConfig.enclosure.half_depth, 6, 180, 40)}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.half_depth = Number(event.target.value);
                              })
                            }
                          />
                          <input
                            type="number"
                            min={1}
                            max={250}
                            step={0.5}
                            aria-label="Enclosure half depth"
                            value={visualConfig.enclosure.half_depth}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.half_depth = clampNumber(Number(event.target.value), 1, 250, draft.enclosure.half_depth);
                              })
                            }
                          />
                        </div>
                      </label>

                      <label className="sv-field sv-range-field">
                        <span className="sv-range-label">
                          <span>Wall height (m)</span>
                          <strong className="sv-num">{visualConfig.enclosure.wall_height} m</strong>
                        </span>
                        <div className="sv-range-inputs">
                          <input
                            type="range"
                            min={3}
                            max={80}
                            step={0.5}
                            aria-label="Enclosure wall height slider"
                            value={clampNumber(visualConfig.enclosure.wall_height, 3, 80, 20)}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.wall_height = Number(event.target.value);
                                if (draft.enclosure.roof_height < draft.enclosure.wall_height) {
                                  draft.enclosure.roof_height = Number((draft.enclosure.wall_height + 2).toFixed(1));
                                }
                              })
                            }
                          />
                          <input
                            type="number"
                            min={1}
                            max={120}
                            step={0.5}
                            aria-label="Enclosure wall height"
                            value={visualConfig.enclosure.wall_height}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.wall_height = clampNumber(Number(event.target.value), 1, 120, draft.enclosure.wall_height);
                              })
                            }
                          />
                        </div>
                      </label>
                    </div>

                    <div className="sv-builder-roof-row">
                      <label className="sv-checkbox">
                        <input
                          type="checkbox"
                          checked={visualConfig.enclosure.roof}
                          onChange={(event) =>
                            applyVisualUpdate((draft) => {
                              draft.enclosure.roof = event.target.checked;
                              if (event.target.checked && (!draft.enclosure.roof_height || draft.enclosure.roof_height < draft.enclosure.wall_height)) {
                                draft.enclosure.roof_height = Number((draft.enclosure.wall_height + 3).toFixed(1));
                              }
                            })
                          }
                        />
                        <span>Roof enclosed</span>
                      </label>
                      {visualConfig.enclosure.roof && (
                        <label className="sv-field sv-roof-height-field">
                          <span>Roof height (m)</span>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            step={0.5}
                            value={visualConfig.enclosure.roof_height}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                draft.enclosure.roof_height = clampNumber(Number(event.target.value), 1, 120, draft.enclosure.roof_height);
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Stage dimensions */}
                  <div className="sv-builder-card">
                    <div className="sv-builder-card-head">
                      <h2>Stage dimensions</h2>
                      {visualConfig.stage ? (
                        <button
                          type="button"
                          className="sv-btn sv-btn--quiet sv-btn--small"
                          onClick={() =>
                            applyVisualUpdate((draft) => {
                              draft.stage = null;
                            })
                          }
                        >
                          Remove stage
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="sv-btn sv-btn--ghost sv-btn--small"
                          onClick={() =>
                            applyVisualUpdate((draft) => {
                              draft.stage = {
                                label: "Stage",
                                shape: "rect",
                                center: [0, 0, -Math.max(6, Math.round(draft.enclosure.half_depth * 0.45))],
                                width: 14,
                                depth: 8,
                                height: 1.2,
                                focus_height: 1.0,
                                led_backdrop: true,
                              };
                            })
                          }
                        >
                          Add stage
                        </button>
                      )}
                    </div>

                    {visualConfig.stage ? (
                      <>
                        <div className="sv-field-row">
                          <label className="sv-field">
                            <span>Stage shape</span>
                            <select
                              value={visualConfig.stage.shape}
                              onChange={(event) =>
                                applyVisualUpdate((draft) => {
                                  if (draft.stage) draft.stage.shape = event.target.value as StageSpec["shape"];
                                })
                              }
                            >
                              {STAGE_SHAPES.map((shape) => (
                                <option key={shape} value={shape}>
                                  {shape}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="sv-field">
                            <span>Z offset (m)</span>
                            <input
                              type="number"
                              min={-250}
                              max={250}
                              step={0.5}
                              value={visualConfig.stage.center[2]}
                              onChange={(event) =>
                                applyVisualUpdate((draft) => {
                                  if (draft.stage) {
                                    draft.stage.center = [
                                      draft.stage.center[0],
                                      draft.stage.center[1],
                                      clampNumber(Number(event.target.value), -250, 250, draft.stage.center[2]),
                                    ];
                                  }
                                })
                              }
                            />
                          </label>
                          <label className="sv-field">
                            <span>Height (m)</span>
                            <input
                              type="number"
                              min={0}
                              max={20}
                              step={0.1}
                              value={visualConfig.stage.height}
                              onChange={(event) =>
                                applyVisualUpdate((draft) => {
                                  if (draft.stage) {
                                    draft.stage.height = clampNumber(Number(event.target.value), 0, 20, draft.stage.height);
                                  }
                                })
                              }
                            />
                          </label>
                        </div>

                        <div className="sv-range-grid">
                          <label className="sv-field sv-range-field">
                            <span className="sv-range-label">
                              <span>Stage width (m)</span>
                              <strong className="sv-num">{visualConfig.stage.width} m</strong>
                            </span>
                            <div className="sv-range-inputs">
                              <input
                                type="range"
                                min={2}
                                max={80}
                                step={0.5}
                                aria-label="Stage width slider"
                                value={clampNumber(visualConfig.stage.width, 2, 80, 14)}
                                onChange={(event) =>
                                  applyVisualUpdate((draft) => {
                                    if (draft.stage) draft.stage.width = Number(event.target.value);
                                  })
                                }
                              />
                              <input
                                type="number"
                                min={1}
                                max={150}
                                step={0.5}
                                aria-label="Stage width"
                                value={visualConfig.stage.width}
                                onChange={(event) =>
                                  applyVisualUpdate((draft) => {
                                    if (draft.stage) draft.stage.width = clampNumber(Number(event.target.value), 1, 150, draft.stage.width);
                                  })
                                }
                              />
                            </div>
                          </label>

                          <label className="sv-field sv-range-field">
                            <span className="sv-range-label">
                              <span>Stage depth (m)</span>
                              <strong className="sv-num">{visualConfig.stage.depth} m</strong>
                            </span>
                            <div className="sv-range-inputs">
                              <input
                                type="range"
                                min={2}
                                max={60}
                                step={0.5}
                                aria-label="Stage depth slider"
                                value={clampNumber(visualConfig.stage.depth, 2, 60, 8)}
                                onChange={(event) =>
                                  applyVisualUpdate((draft) => {
                                    if (draft.stage) draft.stage.depth = Number(event.target.value);
                                  })
                                }
                              />
                              <input
                                type="number"
                                min={1}
                                max={120}
                                step={0.5}
                                aria-label="Stage depth"
                                value={visualConfig.stage.depth}
                                onChange={(event) =>
                                  applyVisualUpdate((draft) => {
                                    if (draft.stage) draft.stage.depth = clampNumber(Number(event.target.value), 1, 120, draft.stage.depth);
                                  })
                                }
                              />
                            </div>
                          </label>
                        </div>

                        <label className="sv-checkbox">
                          <input
                            type="checkbox"
                            checked={visualConfig.stage.led_backdrop !== false}
                            onChange={(event) =>
                              applyVisualUpdate((draft) => {
                                if (draft.stage) draft.stage.led_backdrop = event.target.checked;
                              })
                            }
                          />
                          <span>Include LED backdrop behind stage</span>
                        </label>
                      </>
                    ) : (
                      <p className="sv-muted sv-small">
                        No stage configured (used for cinema screens or sports fields). Click &ldquo;Add stage&rdquo; to place one.
                      </p>
                    )}
                  </div>

                  {/* Per-section seating controls */}
                  <div className="sv-builder-card">
                    <div className="sv-builder-card-head">
                      <h2>Seating sections</h2>
                      <span className="sv-muted sv-small sv-num">{formatNumber(configuredSeatsCount)} configured seats</span>
                    </div>
                    <datalist id="sv-builder-tier-list">
                      {COMMON_TIERS.map((tier) => (
                        <option key={tier} value={tier} />
                      ))}
                    </datalist>

                    <div className="sv-builder-levels">
                      {visualConfig.levels.map((level, levelIndex) => (
                        <div key={`${level.id}-${levelIndex}`} className="sv-builder-level">
                          <div className="sv-builder-level-head">
                            <h3>{level.name || level.id}</h3>
                            <button
                              type="button"
                              className="sv-btn sv-btn--quiet sv-btn--small"
                              onClick={() =>
                                applyVisualUpdate((draft) => {
                                  const targetLevel = draft.levels[levelIndex];
                                  if (!targetLevel) return;
                                  const code = nextSectionCode(draft);
                                  const template = targetLevel.sections[targetLevel.sections.length - 1];
                                  targetLevel.sections.push({
                                    code,
                                    name: `Section ${code}`,
                                    tier: template?.tier ?? "standard",
                                    layout: { kind: "straight", origin: [0, 6], angle: 0 },
                                    rows: 6,
                                    seats_per_row: 12,
                                    elevation: template?.elevation ?? level.elevation ?? 0,
                                    row_depth: template?.row_depth ?? 0.92,
                                    row_rise: template?.row_rise ?? 0.36,
                                  });
                                })
                              }
                            >
                              + Add section
                            </button>
                          </div>

                          <div className="sv-builder-sections">
                            {level.sections.map((section, sectionIndex) => {
                              const sectionKey = `${level.id}-${section.code}-${sectionIndex}`;
                              const minSeats =
                                section.layout.kind === "ring" && section.layout.end_angle - section.layout.start_angle >= 360
                                  ? 8
                                  : 1;
                              const isGeometryOpen = Boolean(expandedGeometry[sectionKey]);
                              const sectionSeats = section.disabled ? 0 : section.rows * section.seats_per_row;
                              return (
                                <div key={sectionKey} className={`sv-builder-section${section.disabled ? " is-disabled" : ""}`}>
                                  <div className="sv-builder-section-head">
                                    <div className="sv-builder-section-id">
                                      <span className="sv-badge sv-badge--brass">{section.code}</span>
                                      <strong>{section.name}</strong>
                                      <span className="sv-muted sv-small">{section.layout.kind}</span>
                                    </div>
                                    <div className="sv-builder-section-meta">
                                      <span className="sv-muted sv-small sv-num">
                                        {section.disabled ? "Disabled" : `${formatNumber(sectionSeats)} seats`}
                                      </span>
                                      <button
                                        type="button"
                                        className="sv-btn sv-btn--quiet sv-btn--small"
                                        aria-expanded={isGeometryOpen}
                                        onClick={() =>
                                          setExpandedGeometry((current) => ({
                                            ...current,
                                            [sectionKey]: !isGeometryOpen,
                                          }))
                                        }
                                      >
                                        {isGeometryOpen ? "Hide geometry" : "Geometry"}
                                      </button>
                                      {level.sections.length > 1 && (
                                        <button
                                          type="button"
                                          className="sv-btn sv-btn--quiet sv-btn--small"
                                          aria-label={`Remove section ${section.name || section.code}`}
                                          onClick={() =>
                                            applyVisualUpdate((draft) => {
                                              draft.levels[levelIndex]?.sections.splice(sectionIndex, 1);
                                            })
                                          }
                                        >
                                          Remove
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div className="sv-builder-section-grid">
                                    <label className="sv-field sv-field--tight">
                                      <span>Rows</span>
                                      <input
                                        type="number"
                                        min={1}
                                        max={100}
                                        step={1}
                                        aria-label={`${section.name || section.code} rows`}
                                        value={section.rows}
                                        onChange={(event) => {
                                          const rows = Math.round(clampNumber(Number(event.target.value), 1, 100, section.rows));
                                          updateSection(levelIndex, sectionIndex, (draftSection) => {
                                            draftSection.rows = rows;
                                            if (draftSection.accessible) {
                                              draftSection.accessible = draftSection.accessible.filter((group) => group.row <= rows);
                                            }
                                          });
                                        }}
                                      />
                                    </label>
                                    <label className="sv-field sv-field--tight">
                                      <span>Seats / row</span>
                                      <input
                                        type="number"
                                        min={minSeats}
                                        max={160}
                                        step={1}
                                        aria-label={`${section.name || section.code} seats per row`}
                                        value={section.seats_per_row}
                                        onChange={(event) => {
                                          const seatsPerRow = Math.round(
                                            clampNumber(Number(event.target.value), minSeats, 160, section.seats_per_row),
                                          );
                                          updateSection(levelIndex, sectionIndex, (draftSection) => {
                                            draftSection.seats_per_row = seatsPerRow;
                                            if (draftSection.aisles_after) {
                                              draftSection.aisles_after = draftSection.aisles_after.filter((ordinal) => ordinal < seatsPerRow);
                                            }
                                            if (draftSection.accessible) {
                                              draftSection.accessible = draftSection.accessible
                                                .map((group) => ({
                                                  ...group,
                                                  ordinals: group.ordinals.filter((ordinal) => ordinal <= seatsPerRow),
                                                }))
                                                .filter((group) => group.ordinals.length > 0);
                                            }
                                          });
                                        }}
                                      />
                                    </label>
                                    <label className="sv-field sv-field--tight">
                                      <span>Elevation (m)</span>
                                      <input
                                        type="number"
                                        min={0}
                                        max={120}
                                        step={0.25}
                                        aria-label={`${section.name || section.code} elevation`}
                                        value={section.elevation ?? level.elevation ?? 0}
                                        onChange={(event) => {
                                          const elevation = clampNumber(
                                            Number(event.target.value),
                                            0,
                                            120,
                                            section.elevation ?? level.elevation ?? 0,
                                          );
                                          updateSection(levelIndex, sectionIndex, (draftSection) => {
                                            draftSection.elevation = elevation;
                                          });
                                        }}
                                      />
                                    </label>
                                    <label className="sv-field sv-field--tight">
                                      <span>Tier</span>
                                      <input
                                        type="text"
                                        list="sv-builder-tier-list"
                                        maxLength={24}
                                        aria-label={`${section.name || section.code} tier`}
                                        value={section.tier}
                                        onChange={(event) => {
                                          const nextTier = event.target.value.replace(/\s+/g, "_").slice(0, 24);
                                          updateSection(levelIndex, sectionIndex, (draftSection) => {
                                            draftSection.tier = nextTier || "standard";
                                          });
                                        }}
                                      />
                                    </label>
                                  </div>

                                  {isGeometryOpen && (
                                    <div className="sv-builder-section-extra">
                                      <div className="sv-builder-section-grid">
                                        <label className="sv-field sv-field--tight">
                                          <span>Row rise (m)</span>
                                          <input
                                            type="number"
                                            min={0}
                                            max={1.2}
                                            step={0.04}
                                            value={section.row_rise ?? 0.36}
                                            onChange={(event) =>
                                              updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                draftSection.row_rise = clampNumber(Number(event.target.value), 0, 1.2, draftSection.row_rise ?? 0.36);
                                              })
                                            }
                                          />
                                        </label>
                                        <label className="sv-field sv-field--tight">
                                          <span>Row depth (m)</span>
                                          <input
                                            type="number"
                                            min={0.6}
                                            max={2}
                                            step={0.04}
                                            value={section.row_depth ?? 0.92}
                                            onChange={(event) =>
                                              updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                draftSection.row_depth = clampNumber(Number(event.target.value), 0.6, 2, draftSection.row_depth ?? 0.92);
                                              })
                                            }
                                          />
                                        </label>
                                        {section.layout.kind === "straight" ? (
                                          <>
                                            <label className="sv-field sv-field--tight">
                                              <span>Origin Z (m)</span>
                                              <input
                                                type="number"
                                                min={-250}
                                                max={250}
                                                step={0.5}
                                                value={section.layout.origin[1]}
                                                onChange={(event) =>
                                                  updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                    if (draftSection.layout.kind === "straight") {
                                                      draftSection.layout.origin = [
                                                        draftSection.layout.origin[0],
                                                        clampNumber(Number(event.target.value), -250, 250, draftSection.layout.origin[1]),
                                                      ];
                                                    }
                                                  })
                                                }
                                              />
                                            </label>
                                            <label className="sv-field sv-field--tight">
                                              <span>Heading (°)</span>
                                              <input
                                                type="number"
                                                min={-360}
                                                max={720}
                                                step={5}
                                                value={section.layout.angle}
                                                onChange={(event) =>
                                                  updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                    if (draftSection.layout.kind === "straight") {
                                                      draftSection.layout.angle = clampNumber(Number(event.target.value), -360, 720, draftSection.layout.angle);
                                                    }
                                                  })
                                                }
                                              />
                                            </label>
                                          </>
                                        ) : (
                                          <>
                                            <label className="sv-field sv-field--tight">
                                              <span>Inner radius (m)</span>
                                              <input
                                                type="number"
                                                min={1}
                                                max={400}
                                                step={0.5}
                                                value={section.layout.inner_radius}
                                                onChange={(event) =>
                                                  updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                    if (draftSection.layout.kind === "arc" || draftSection.layout.kind === "ring") {
                                                      draftSection.layout.inner_radius = clampNumber(
                                                        Number(event.target.value),
                                                        1,
                                                        400,
                                                        draftSection.layout.inner_radius,
                                                      );
                                                    }
                                                  })
                                                }
                                              />
                                            </label>
                                            <label className="sv-field sv-field--tight">
                                              <span>Span (°)</span>
                                              <input
                                                type="number"
                                                min={5}
                                                max={360}
                                                step={5}
                                                value={Number((section.layout.end_angle - section.layout.start_angle).toFixed(1))}
                                                onChange={(event) =>
                                                  updateSection(levelIndex, sectionIndex, (draftSection) => {
                                                    if (draftSection.layout.kind === "arc" || draftSection.layout.kind === "ring") {
                                                      const span = clampNumber(Number(event.target.value), 5, 360, 45);
                                                      draftSection.layout.end_angle = Number((draftSection.layout.start_angle + span).toFixed(2));
                                                    }
                                                  })
                                                }
                                              />
                                            </label>
                                          </>
                                        )}
                                      </div>
                                      <label className="sv-checkbox">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(section.disabled)}
                                          onChange={(event) =>
                                            updateSection(levelIndex, sectionIndex, (draftSection) => {
                                              draftSection.disabled = event.target.checked;
                                            })
                                          }
                                        />
                                        <span>Disable section</span>
                                      </label>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Keep raw JSON visible in a collapsible panel open by default for power edits & E2E compatibility. */}
              <details open className="sv-advanced-json">
                <summary>Advanced JSON (schema 1.0)</summary>
                <div className="sv-advanced-json-body">
                  <textarea
                    className="sv-code"
                    rows={12}
                    spellCheck={false}
                    aria-label="Venue configuration (JSON, schema 1.0)"
                    value={configText}
                    onChange={(event) => setConfigText(event.target.value)}
                    aria-describedby="config-help"
                  />
                </div>
              </details>
            </div>
          )}

          {editorMode === "json" && (
            <label className="sv-field">
              <span>Venue configuration (JSON, schema 1.0)</span>
              <textarea
                className="sv-code"
                rows={20}
                spellCheck={false}
                value={configText}
                onChange={(event) => setConfigText(event.target.value)}
                aria-describedby="config-help"
              />
            </label>
          )}

          <p id="config-help" className="sv-muted sv-small">
            Sections support the layout kinds <code>straight</code>, <code>arc</code> and <code>ring</code>. Visual
            changes sync directly with the JSON and live 3D preview.
          </p>

          {error && (
            <p className="sv-form-error" role="alert">
              {error}
            </p>
          )}
          <div className="sv-builder-actions">
            <button type="button" className="sv-btn sv-btn--ghost" onClick={() => void runPreview()} disabled={busy !== "" || !configText}>
              {busy === "preview" ? "Generating…" : "Refresh 3D preview"}
            </button>
            <button type="button" className="sv-btn sv-btn--primary" onClick={() => void createVenue()} disabled={busy !== "" || !configText}>
              {busy === "create" ? "Creating…" : "Create venue"}
            </button>
          </div>
        </section>

        <section className="sv-builder-preview" aria-label="3D preview">
          <div className="sv-preview-stage">
            {sourceLoading ? (
              <LoadingState title="Loading venue configuration…" />
            ) : preview ? (
              <VenueCanvas className="sv-preview-canvas" dpr={[1, 1.6]} shadows={false}>
                <VenueScene config={preview.resolved_config} seats={seats} priceCategories={PREVIEW_CATEGORIES} mode="showcase" />
              </VenueCanvas>
            ) : (
              <div className="sv-preview-empty">
                {sourceError ? (
                  <ErrorState title="Source venue unavailable" message={sourceError} />
                ) : (
                  <>
                    <Spinner label="Waiting for preview" />
                    <p className="sv-state-title">No preview yet</p>
                    <p className="sv-state-text">Choose “Refresh 3D preview” to generate the model from the configuration.</p>
                  </>
                )}
              </div>
            )}
            {busy === "preview" && (
              <div className="sv-preview-busy">
                <Spinner label="Generating preview" />
              </div>
            )}
            {autoSyncing && busy !== "preview" && preview && (
              <div className="sv-preview-updating" role="status">
                <span className="sv-live-dot" aria-hidden="true" />
                <span>Updating preview…</span>
              </div>
            )}
          </div>
          {preview ? (
            <dl className="sv-preview-stats">
              <div>
                <dt>Seats generated</dt>
                <dd className="sv-num">{formatNumber(preview.total_seats)}</dd>
              </div>
              <div>
                <dt>Accessible seats</dt>
                <dd className="sv-num">{formatNumber(preview.accessible_seats)}</dd>
              </div>
              <div>
                <dt>Sections</dt>
                <dd className="sv-num">{preview.sections.length}</dd>
              </div>
              <div>
                <dt>Shown in preview</dt>
                <dd className="sv-num">{preview.sample_seats.length} seats</dd>
              </div>
            </dl>
          ) : (
            <p className="sv-provenance">The preview renders the first 80 generated seats plus the full architecture.</p>
          )}
          <p className="sv-provenance">
            Saving validates the configuration on the server. A saved venue's capacity is counted from its generated
            seats. Existing events keep their own seat inventory until you rebuild it.
          </p>
        </section>
      </div>
    </main>
  );
}
