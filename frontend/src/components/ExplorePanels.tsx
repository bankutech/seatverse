import { useMemo, useState } from "react";
import { computeSeatScore } from "../venue-engine/sightlines";

import {
  formatAngle,
  formatDistance,
  formatMoney,
  QUALITY_LABELS,
  seatIdentity,
  STATUS_LABELS,
} from "../lib/format";
import type { Inventory, PriceCategory, Seat } from "../lib/types";

interface IconProps {
  size?: number;
  className?: string;
}

export function IconHelp({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9.25" />
      <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2.1-2.4 3.7" />
      <circle cx="12" cy="17.25" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconClose({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function IconBack({ size = 15, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="M19 12H5m0 0 6-6m-6 6 6 6" />
    </svg>
  );
}

function IconDragOrbit({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="2.25" />
      <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M9.5 5.5 12 3l2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5" />
    </svg>
  );
}

function IconZoom({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="M20.5 20.5 15.6 15.6M8.25 10.75h5M10.75 8.25v5" />
    </svg>
  );
}

function IconArrowKeys({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <rect x="8.5" y="3.5" width="7" height="6.5" rx="1.5" />
      <rect x="3" y="13" width="6.5" height="6.5" rx="1.5" />
      <rect x="14.5" y="13" width="6.5" height="6.5" rx="1.5" />
      <path d="M12 7.8V5.8m0 0-1.1 1.1M12 5.8l1.1 1.1M7.2 16.2H5.2m0 0 1-1m-1 1 1 1M16.8 16.2h2m0 0-1-1m1 1-1 1" />
    </svg>
  );
}

function IconEscReturn({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

function IconChevronDown({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function IconChevronUp({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="m18 15-6-6-6 6" />
    </svg>
  );
}

function IconAccessible({ size = 11, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="4.5" r="1.75" />
      <path d="M10.5 8.5v5.5h5.25l1.75 4.5M10.5 11.25h4.25" />
      <path d="M14.5 16.5a4.5 4.5 0 1 1-6.25-4.1" />
    </svg>
  );
}

export function RatingDots({ rating }: { rating: number }) {
  return (
    <span className="sv-dots" role="img" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((dot) => (
        <span key={dot} className={`sv-dot${dot <= rating ? " is-on" : ""}`} />
      ))}
    </span>
  );
}

function StatusChip({ seat, selected }: { seat: Seat; selected: boolean }) {
  if (selected) return <span className="sv-status sv-status--selected">Selected</span>;
  return <span className={`sv-status sv-status--${seat.status}`}>{STATUS_LABELS[seat.status] ?? seat.status}</span>;
}

function TierChip({ category }: { category: PriceCategory | undefined }) {
  if (!category) return null;
  return (
    <span className="sv-tier">
      <span className="sv-tier-swatch" style={{ background: category.color }} aria-hidden="true" />
      {category.name}
    </span>
  );
}

// ----------------------------------------------------------------------------- controls legend popover

export function ControlsLegendPopover({ onClose }: { onClose: () => void }) {
  return (
    <section
      id="explore-controls-popover"
      className="sv-controls-popover sv-panel"
      role="dialog"
      aria-label="Controls and keyboard shortcuts"
      data-testid="controls-popover"
    >
      <div className="sv-controls-head">
        <div>
          <h2>Controls &amp; shortcuts</h2>
          <p>Navigate with pointer, touch or keyboard.</p>
        </div>
        <button type="button" className="sv-icon-btn" onClick={onClose} aria-label="Close controls legend">
          <IconClose size={16} />
        </button>
      </div>
      <dl className="sv-controls-list">
        <div className="sv-controls-item">
          <dt>
            <span className="sv-controls-icon">
              <IconDragOrbit size={16} />
            </span>
            <kbd className="sv-kbd">Drag</kbd>
          </dt>
          <dd>Orbit the venue, or look around in seat view</dd>
        </div>
        <div className="sv-controls-item">
          <dt>
            <span className="sv-controls-icon">
              <IconZoom size={16} />
            </span>
            <span className="sv-kbd-group">
              <kbd className="sv-kbd">Scroll</kbd>
              <span className="sv-controls-sep" aria-hidden="true">
                /
              </span>
              <kbd className="sv-kbd">Pinch</kbd>
            </span>
          </dt>
          <dd>Zoom camera in and out</dd>
        </div>
        <div className="sv-controls-item">
          <dt>
            <span className="sv-controls-icon">
              <IconArrowKeys size={16} />
            </span>
            <kbd className="sv-kbd">Arrow keys</kbd>
          </dt>
          <dd>Turn in seat view (hold Shift for faster)</dd>
        </div>
        <div className="sv-controls-item">
          <dt>
            <span className="sv-controls-icon">
              <IconEscReturn size={16} />
            </span>
            <kbd className="sv-kbd">Esc</kbd>
          </dt>
          <dd>Return to overview or close open panels</dd>
        </div>
      </dl>
    </section>
  );
}

// ----------------------------------------------------------------------------- overview hover plate

interface SeatPlateProps {
  seat: Seat | null;
  category: PriceCategory | undefined;
  currency: string;
  selected: boolean;
  inCompare: boolean;
  onView: (seat: Seat) => void;
  onToggleCompare: (seat: Seat) => void;
}

export function SeatPlate({ seat, category, currency, selected, inCompare, onView, onToggleCompare }: SeatPlateProps) {
  if (!seat) {
    return (
      <div className="sv-hint sv-panel" aria-hidden="true">
        <span>Drag to orbit</span>
        <span>Scroll to zoom</span>
        <span>Click seats to select · Compare or Hold in tray</span>
      </div>
    );
  }
  const sight = seat.sightline;
  return (
    <section className="sv-plate sv-panel" aria-label="Seat details" data-testid="seat-plate">
      <div className="sv-plate-top">
        <TierChip category={category} />
        <StatusChip seat={seat} selected={selected} />
      </div>
      <h2 className="sv-plate-title">{seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}</h2>
      <p className="sv-plate-price">
        <strong>{formatMoney(seat.priceCents, currency)}</strong>
        {seat.accessible && <span className="sv-badge">Access unverified</span>}
      </p>
      {seat.accessible && (
        <p className="sv-muted" style={{ fontSize: "0.82rem", marginTop: "0.25rem" }}>
          Designated location in this model. Confirm dimensions, companion seating and step-free routes with the venue.
        </p>
      )}
      {sight ? (
        <dl className="sv-metrics">
          <div>
            <dt>Seat-to-{sight.primary_target.toLowerCase()}</dt>
            <dd>{formatDistance(sight.distance_m)}</dd>
          </div>
          <div>
            <dt>View angle</dt>
            <dd>{formatAngle(sight.elevation_deg)}</dd>
          </div>
          <div>
            <dt>Sightline estimate</dt>
            <dd>
              {QUALITY_LABELS[sight.quality]} <RatingDots rating={sight.rating} />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="sv-plate-note">No sightline estimate is stored for this seat.</p>
      )}
      <div className="sv-plate-actions">
        <button type="button" className="sv-btn sv-btn--primary sv-btn--small" onClick={() => onView(seat)}>
          {seat.status === "available" ? (selected ? "Back to this view" : "See the view") : "See the view"}
        </button>
        {seat.status === "available" && (
          <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => onToggleCompare(seat)}>
            {inCompare ? "Remove from compare" : "Add to compare"}
          </button>
        )}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------- seat view viewfinder

interface ViewFinderProps {
  seat: Seat;
  category: PriceCategory | undefined;
  currency: string;
  selected: boolean;
  inCompare: boolean;
  onSelect: (seat: Seat) => void;
  onToggleCompare: (seat: Seat) => void;
  onExit: () => void;
}

export function ViewFinder({ seat, category, currency, selected, inCompare, onSelect, onToggleCompare, onExit }: ViewFinderProps) {
  const sight = seat.sightline;
  const available = seat.status === "available";
  return (
    <section className="sv-viewfinder" aria-label="View from this seat" data-testid="viewfinder">
      <div className="sv-viewfinder-id">
        <p className="sv-viewfinder-eyebrow">Your view from</p>
        <h2>{seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}</h2>
        <div className="sv-plate-top">
          <TierChip category={category} />
          <span className="sv-plate-price">
            <strong>{formatMoney(seat.priceCents, currency)}</strong>
          </span>
          <StatusChip seat={seat} selected={selected} />
        </div>
      </div>

      {sight && (
        <dl className="sv-viewfinder-metrics">
          <div>
            <dt>To {sight.primary_target.toLowerCase()}</dt>
            <dd>{formatDistance(sight.distance_m)}</dd>
          </div>
          <div>
            <dt>Elevation</dt>
            <dd>{formatAngle(sight.elevation_deg)}</dd>
          </div>
          <div>
            <dt>Off-axis</dt>
            <dd>{formatAngle(sight.offset_deg)}</dd>
          </div>
          <div>
            <dt>Seat score</dt>
            <dd>
              <strong>{computeSeatScore(sight)}/100</strong> · {QUALITY_LABELS[sight.quality]}
              {sight.quality === "clear" && Math.abs(sight.offset_deg) <= 15 && Math.abs(sight.elevation_deg) <= 15 ? " · Sweet spot" : ""}
              {Math.abs(sight.elevation_deg) > 25 ? " · Steep tilt" : ""} <RatingDots rating={sight.rating} />
            </dd>
          </div>
        </dl>
      )}

      <div className="sv-viewfinder-actions">
        {available ? (
          selected ? (
            <>
              <span className="sv-in-selection">In your selection</span>
              <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => onSelect(seat)}>
                Remove seat
              </button>
            </>
          ) : (
            <button type="button" className="sv-btn sv-btn--primary sv-btn--small" onClick={() => onSelect(seat)}>
              Select this seat
            </button>
          )
        ) : (
          <span className="sv-unavailable-note">This seat is {STATUS_LABELS[seat.status]?.toLowerCase() ?? "not available"}.</span>
        )}
        {available && (
          <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={() => onToggleCompare(seat)}>
            {inCompare ? "In compare" : "Add to compare"}
          </button>
        )}
        <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={onExit}>
          Back to venue
        </button>
      </div>

      <p className="sv-viewfinder-provenance">
        Geometry-based preview: camera at {sight?.eye_height_m ?? 1.15} m seated eye height, aimed at the {sight?.primary_target.toLowerCase() ?? "stage"}. Sightline values are simulated from the venue model, not measured or photographically verified.
      </p>
    </section>
  );
}

// ----------------------------------------------------------------------------- selection tray

interface SelectionTrayProps {
  seats: Seat[];
  previewSeatId?: number | null;
  currency: string;
  busy: boolean;
  compareCount: number;
  onPreview?: (seatId: number) => void;
  onRemove: (seatId: number) => void;
  onClear: () => void;
  onHold: () => void;
  onCompare: () => void;
  hidden?: boolean;
}

export function SelectionTray({ seats, previewSeatId, currency, busy, compareCount, onPreview, onRemove, onClear, onHold, onCompare, hidden }: SelectionTrayProps) {
  const total = seats.reduce((sum, seat) => sum + seat.priceCents, 0);
  if (hidden) return null;
  return (
    <section className="sv-tray sv-panel" aria-label="Your selection" data-testid="selection-tray">
      {seats.length === 0 ? (
        <p className="sv-tray-empty">
          No seats selected yet. Pick a seat in the model or open the seat index.
        </p>
      ) : (
        <>
          <div className="sv-tray-chips">
            {seats.map((seat) => (
              <span key={seat.id} className={`sv-seat-chip${previewSeatId === seat.id ? " is-active" : ""}`}>
                <button
                  type="button"
                  className="sv-chip-preview"
                  onClick={() => onPreview?.(seat.id)}
                  title={`Inspect 3D view from ${seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}`}
                  style={{ background: "none", border: 0, color: "inherit", padding: 0, font: "inherit", cursor: "pointer" }}
                >
                  {seat.section} · {seat.rowLabel}
                  {seat.number}
                </button>
                <button
                  type="button"
                  className="sv-chip-remove"
                  onClick={() => onRemove(seat.id)}
                  aria-label={`Remove ${seatIdentity(seat.sectionName, seat.rowLabel, seat.number)}`}
                >
                  <IconClose size={12} />
                </button>
              </span>
            ))}
          </div>
          <div className="sv-tray-sum">
            <div className="sv-tray-total">
              <span>{seats.length === 1 ? "1 seat" : `${seats.length} seats`}</span>
              <strong className="sv-num">{formatMoney(total, currency)}</strong>
            </div>
            <div className="sv-tray-actions">
              <button type="button" className="sv-btn sv-btn--ghost sv-btn--small" onClick={onCompare} disabled={compareCount === 0}>
                Compare{compareCount > 0 ? ` (${compareCount})` : ""}
              </button>
              <button type="button" className="sv-btn sv-btn--quiet sv-btn--small" onClick={onClear}>
                Clear
              </button>
              <button type="button" className="sv-btn sv-btn--primary sv-btn--small" onClick={onHold} disabled={busy}>
                {busy ? "Holding…" : `Hold ${seats.length === 1 ? "seat" : `${seats.length} seats`}`}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------- seat index (accessible seat finder)

interface SeatIndexPanelProps {
  inventory: Inventory;
  selectedIds: number[];
  previewSeatId: number | null;
  onToggleSeat: (seatId: number) => void;
  onClose: () => void;
}

interface SectionGroup {
  code: string;
  name: string;
  priceKey: string;
  total: number;
  available: number;
  rows: { label: string; seats: Seat[] }[];
}

export function SeatIndexPanel({ inventory, selectedIds, previewSeatId, onToggleSeat, onClose }: SeatIndexPanelProps) {
  const groups = useMemo<SectionGroup[]>(() => {
    const bySection = new Map<string, { code: string; name: string; priceKey: string; total: number; available: number; rows: Map<string, Seat[]> }>();
    for (const seat of inventory.seats) {
      let section = bySection.get(seat.section);
      if (!section) {
        section = { code: seat.section, name: seat.sectionName, priceKey: seat.priceKey, total: 0, available: 0, rows: new Map() };
        bySection.set(seat.section, section);
      }
      section.total += 1;
      if (seat.status === "available") section.available += 1;
      const key = `${String(seat.row).padStart(3, "0")}`;
      const list = section.rows.get(key);
      if (list) list.push(seat);
      else section.rows.set(key, [seat]);
    }
    const result: SectionGroup[] = [];
    for (const section of bySection.values()) {
      const rows = Array.from(section.rows.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, seats]) => ({ label: seats[0].rowLabel, seats: seats.sort((a, b) => a.number - b.number) }));
      result.push({ code: section.code, name: section.name, priceKey: section.priceKey, total: section.total, available: section.available, rows });
    }
    // Natural section order: numeric codes ascending, then alphabetical.
    result.sort((a, b) => {
      const na = Number(a.code);
      const nb = Number(b.code);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.code.localeCompare(b.code);
    });
    return result;
  }, [inventory]);

  const [sectionCode, setSectionCode] = useState<string>("");
  const [rowLabel, setRowLabel] = useState<string>("");
  const [availableOnly, setAvailableOnly] = useState(true);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);

  const activeSection =
    groups.find((group) => group.code === sectionCode) ?? groups.find((group) => group.available > 0) ?? groups[0];
  const rowsWithSeats = activeSection.rows.filter((row) => !availableOnly || row.seats.some((seat) => seat.status === "available" || selectedIds.includes(seat.id)));
  const activeRow = rowsWithSeats.find((row) => row.label === rowLabel) ?? rowsWithSeats[0] ?? activeSection.rows[0];
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const category = inventory.priceCategories.find((item) => item.key === activeSection.priceKey);

  const visibleSeats = activeRow
    ? availableOnly
      ? activeRow.seats.filter((seat) => seat.status === "available" || selectedSet.has(seat.id) || seat.id === previewSeatId)
      : activeRow.seats
    : [];

  return (
    <aside className={`sv-index sv-panel${sheetCollapsed ? " is-collapsed" : ""}`} aria-label="Seat index" data-testid="seat-index">
      <button
        type="button"
        className="sv-sheet-handle"
        onClick={() => setSheetCollapsed((collapsed) => !collapsed)}
        aria-expanded={!sheetCollapsed}
        aria-label={sheetCollapsed ? "Expand seat index" : "Collapse seat index"}
      >
        <span className="sv-sheet-pill" aria-hidden="true" />
      </button>

      <div className="sv-index-head">
        <div>
          <h2>Seat index</h2>
          <p>
            {sheetCollapsed
              ? `${activeSection.name} · ${activeSection.available} open`
              : "Pick a section, row and seat number."}
          </p>
        </div>
        <div className="sv-index-head-actions">
          {selectedIds.length > 0 && (
            <button type="button" className="sv-btn sv-btn--primary sv-btn--small sv-review-picks" onClick={onClose}>
              Review ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            className="sv-icon-btn sv-sheet-collapse-btn"
            onClick={() => setSheetCollapsed((collapsed) => !collapsed)}
            aria-expanded={!sheetCollapsed}
            aria-label={sheetCollapsed ? "Expand seat index" : "Collapse seat index"}
          >
            {sheetCollapsed ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
          </button>
          <button type="button" className="sv-icon-btn" onClick={onClose} aria-label="Close seat index">
            <IconClose size={16} />
          </button>
        </div>
      </div>

      <div className="sv-index-body">
        <label className="sv-field sv-field--tight">
          <span>Section</span>
          <select
            value={activeSection.code}
            onChange={(event) => {
              setSectionCode(event.target.value);
              setRowLabel("");
            }}
          >
            {groups.map((group) => (
              <option key={group.code} value={group.code}>
                {group.name} — {group.available} of {group.total} available
              </option>
            ))}
          </select>
        </label>

        <div className="sv-index-rowline">
          <TierChip category={category} />
          <label className="sv-checkbox">
            <input type="checkbox" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} />
            <span>Available only</span>
          </label>
        </div>

        <div className="sv-rowchips" role="group" aria-label="Rows">
          {rowsWithSeats.map((row) => (
            <button
              key={row.label}
              type="button"
              className={`sv-rowchip${activeRow?.label === row.label ? " is-active" : ""}`}
              onClick={() => setRowLabel(row.label)}
              aria-pressed={activeRow?.label === row.label}
            >
              Row {row.label}
            </button>
          ))}
          {rowsWithSeats.length === 0 && <span className="sv-index-empty">No available seats in this section.</span>}
        </div>

        <div className="sv-seatgrid" role="group" aria-label={`Seats in row ${activeRow?.label ?? ""}`}>
          {visibleSeats.map((seat) => {
            const selected = selectedSet.has(seat.id);
            const viewing = previewSeatId === seat.id;
            const label = `Seat ${seat.number}, row ${seat.rowLabel}, ${seat.sectionName}, ${selected ? "selected" : seat.status}, ${formatMoney(seat.priceCents, inventory.currency)}`;
            return (
              <button
                key={seat.id}
                type="button"
                data-seat-code={seat.code}
                className={`sv-seatchip sv-seatchip--${selected ? "selected" : seat.status}${viewing ? " is-viewing" : ""}`}
                disabled={seat.status !== "available"}
                aria-label={label}
                aria-pressed={selected}
                title={label}
                onClick={() => onToggleSeat(seat.id)}
              >
                {seat.number}
                {seat.accessible && (
                  <span className="sv-seatchip-a11y" aria-hidden="true">
                    <IconAccessible size={10} />
                  </span>
                )}
              </button>
            );
          })}
          {visibleSeats.length === 0 && <span className="sv-index-empty">No seats to show for this row.</span>}
        </div>

        <div className="sv-index-legend" aria-hidden="true">
          <span><i className="sv-swatch sv-swatch--available" />Available</span>
          <span><i className="sv-swatch sv-swatch--selected" />Selected</span>
          <span><i className="sv-swatch sv-swatch--reserved" />On hold</span>
          <span><i className="sv-swatch sv-swatch--sold" />Sold</span>
        </div>
      </div>
    </aside>
  );
}
