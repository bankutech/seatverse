import { useState } from "react";
import { Link } from "react-router-dom";

import { formatLongDate, formatMoney, formatNumber, percent } from "../lib/format";
import type { EventDetail } from "../lib/types";
import { cinemaFormatDimensions, type CinemaFormat } from "../venue-engine/cinemaFormats";

interface DecisionLadderProps {
  event: EventDetail;
}

export function DecisionLadder({ event }: DecisionLadderProps) {
  const isCinema = event.resolved_config.type === "cinema";
  const [presentation, setPresentation] = useState<CinemaFormat>(isCinema ? "imax" : "standard");

  const sortedTiers = [...event.price_categories].sort((a, b) => a.price_cents - b.price_cents);
  const lowestTier = sortedTiers[0];
  const highestTier = sortedTiers[sortedTiers.length - 1];
  const surchargeCents = lowestTier && highestTier ? highestTier.price_cents - lowestTier.price_cents : 0;

  const activeFormat = cinemaFormatDimensions(event.resolved_config, presentation);
  const LADDER_FORMATS = ["standard", "imax", "dolby", "screenx"] as const;

  const openPct = percent(event.seats_available, event.seats_total);
  const topSection = [...event.stats.by_section].sort((a, b) => b.available - a.available)[0];
  const bestTier = highestTier ?? lowestTier;
  const bestTierStats = bestTier ? event.stats.by_category[bestTier.key] : undefined;

  const whenVerdict =
    openPct >= 25
      ? isCinema
        ? "Worth the auditorium trip — open central seats give a wide field of view a home TV cannot match."
        : "Good availability — strong sightlines remain open ahead of doors."
      : "Limited seats left — check the 3D seat score before booking, or pick an off-peak slot.";

  const whetherVerdict =
    surchargeCents <= 0
      ? "Single price band across the house — pick the highest 3D seat score near the centre."
      : surchargeCents <= 1000
        ? `Only +${formatMoney(surchargeCents, event.currency)} over ${lowestTier.name} — worth it for centre-axis alignment and lower off-axis distortion.`
        : `+${formatMoney(surchargeCents, event.currency)} premium over ${lowestTier.name} — inspect both bands in 3D Compare to see if the elevation and angle justify the gap.`;

  return (
    <section className="sv-decision" aria-labelledby="decision-ladder-title">
      <div className="sv-decision-head">
        <div>
          <p className="sv-eyebrow">SeatVerse Decision Ladder</p>
          <h2 id="decision-ladder-title">Should you book this room — and where?</h2>
        </div>
        <Link to="/events" className="sv-textlink">
          Switch title ↗
        </Link>
      </div>

      <ol className="sv-ladder-list">
        <li className="sv-ladder-row">
          <span className="sv-ladder-step">WHAT</span>
          <div className="sv-ladder-title">Pick a title to evaluate</div>
          <div className="sv-ladder-body">
            <strong>{event.title}</strong> · {event.performer} · {formatNumber(event.seats_available)} of{" "}
            {formatNumber(event.seats_total)} seats open ({openPct}% available). The catalog is input; your room view is the decision.
          </div>
        </li>

        <li className="sv-ladder-row">
          <span className="sv-ladder-step">HOW</span>
          <div className="sv-ladder-title">Which presentation fits?</div>
          <div className="sv-ladder-body">
            {isCinema ? (
              <>
                <div className="sv-ladder-pills" role="group" aria-label="Evaluate presentation format">
                  {LADDER_FORMATS.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`sv-filter-chip${presentation === fmt ? " is-active" : ""}`}
                      aria-pressed={presentation === fmt}
                      onClick={() => setPresentation(fmt)}
                    >
                      {cinemaFormatDimensions(event.resolved_config, fmt).label}
                    </button>
                  ))}
                </div>
                <p className="sv-ladder-note">
                  <strong>{activeFormat.size}</strong> — {activeFormat.note}{" "}
                  <Link to={`/events/${event.slug}/explore?format=${presentation}`} className="sv-textlink">
                    Preview {activeFormat.label} in 3D →
                  </Link>
                </p>
              </>
            ) : (
              <p>
                <strong>{event.venue.name}</strong> ({event.venue.venue_type}) — {event.venue.levels.length} tier
                {event.venue.levels.length === 1 ? "" : "s"} modelled with live sightline rays toward the{" "}
                {event.resolved_config.stage ? "stage" : event.resolved_config.field ? "field" : "screen"}.
              </p>
            )}
          </div>
        </li>

        <li className="sv-ladder-row">
          <span className="sv-ladder-step">WHERE</span>
          <div className="sv-ladder-title">Which seat band works best?</div>
          <div className="sv-ladder-body">
            {bestTier ? (
              <>
                <strong>{bestTier.name}</strong> ({formatMoney(bestTier.price_cents, event.currency)}
                {bestTierStats ? `, ${formatNumber(bestTierStats.available)} open` : ""})
                {topSection ? ` · Most availability currently in ${topSection.name} (${formatNumber(topSection.available)} open).` : "."}{" "}
                Aim for rows with &le;15° horizontal skew and &le;15° vertical tilt for a 90–100 Seat Score.
              </>
            ) : (
              "Inspect seats in the 3D auditorium to find low off-axis angles."
            )}
          </div>
        </li>

        <li className="sv-ladder-row">
          <span className="sv-ladder-step">WHEN</span>
          <div className="sv-ladder-title">Room now, or wait?</div>
          <div className="sv-ladder-body">
            <strong>{formatLongDate(event.starts_at)}</strong> — {whenVerdict}
          </div>
        </li>

        <li className="sv-ladder-row">
          <span className="sv-ladder-step">WHETHER</span>
          <div className="sv-ladder-title">Is the premium surcharge worth it?</div>
          <div className="sv-ladder-body">{whetherVerdict}</div>
        </li>
      </ol>
    </section>
  );
}
