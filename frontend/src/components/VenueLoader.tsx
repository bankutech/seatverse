import { CSSProperties } from "react";

/**
 * Building the room: a small seating-bowl diagram whose seats light up in a wave
 * while the client reads the event and its seat inventory. Stages come from real
 * request states (event fetched, inventory decoding), never from a timer.
 */

const ROWS = [
  { r: 30, span: 150, count: 15 },
  { r: 44, span: 164, count: 21 },
  { r: 59, span: 176, count: 27 },
  { r: 75, span: 186, count: 33 },
];

function bowlDots(): { x: number; y: number; delay: number }[] {
  const dots: { x: number; y: number; delay: number }[] = [];
  for (const row of ROWS) {
    for (let i = 0; i < row.count; i += 1) {
      // Angles from 0 = straight ahead (top) to +-90 deg at the sides, arcs wrap the stage.
      const spread = ((row.span / 2) * Math.PI) / 180;
      const angle = -spread + (i / (row.count - 1)) * spread * 2;
      const x = 110 + row.r * Math.sin(angle);
      const y = 88 - row.r * Math.cos(angle) * 0.82;
      // Wave travels from the centre outward.
      const delay = Math.abs(i - (row.count - 1) / 2) * 0.045 + dots.length * 0.004;
      dots.push({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), delay });
    }
  }
  return dots;
}

const DOTS = bowlDots();

const ARC_PATHS = ROWS.map((row) => {
  const spread = ((row.span / 2) * Math.PI) / 180;
  const x1 = 110 + row.r * Math.sin(-spread);
  const y1 = 88 - row.r * Math.cos(-spread) * 0.82;
  const x2 = 110 + row.r * Math.sin(spread);
  const y2 = 88 - row.r * Math.cos(spread) * 0.82;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A ${row.r} ${(row.r * 0.82).toFixed(1)} 0 0 0 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
});

export interface LoaderStep {
  label: string;
  state: "done" | "active" | "todo";
}

export function BowlDiagram({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      className={`sv-bowl${compact ? " sv-bowl--compact" : ""}`}
      viewBox="0 0 220 110"
      role="img"
      aria-label="Seating bowl being drawn"
    >
      {/* stage bar */}
      <rect className="sv-bowl-stage" x="72" y="6" width="76" height="4" rx="2" />
      {ARC_PATHS.map((d, i) => (
        <path key={i} className="sv-bowl-arc" d={d} style={{ animationDelay: `${0.12 * i}s` }} />
      ))}
      {DOTS.map((dot, i) => (
        <circle
          key={i}
          className="sv-bowl-dot"
          cx={dot.x}
          cy={dot.y}
          r="1.9"
          style={{ "--d": `${dot.delay}s` } as CSSProperties}
        />
      ))}
    </svg>
  );
}

interface VenueLoaderProps {
  title: string;
  subtitle?: string;
  steps: LoaderStep[];
}

export function VenueLoader({ title, subtitle, steps }: VenueLoaderProps) {
  return (
    <div className="sv-venueloader" role="status" aria-live="polite">
      <BowlDiagram />
      <p className="sv-venueloader-title">{title}</p>
      {subtitle && <p className="sv-venueloader-sub">{subtitle}</p>}
      <ol className="sv-venueloader-steps">
        {steps.map((step) => (
          <li key={step.label} className={`is-${step.state}`}>
            <span className="sv-venueloader-mark" aria-hidden="true" />
            {step.label}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Small fallback used while a route's code chunk is fetched. */
export function RouteLoader() {
  return (
    <div className="sv-routeloader" role="status" aria-live="polite" aria-label="Loading page">
      <BowlDiagram compact />
      <p>Setting the stage</p>
    </div>
  );
}
