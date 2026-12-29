import type { Seat, ScreenSpec } from "../lib/types";
import { computeSeatScore } from "./sightlines";

export type Preference =
  | "Balanced"
  | "Immersive"
  | "Lower price"
  | "Aisle"
  | "Back rows";

/** Angle between the two horizontal edges at modelled seated eye height.
 * Treat the screen as a chord, including for a curved projection surface. */
export function screenAngle(seat: Seat, screen: ScreenSpec) {
  const [nx, , nz] = screen.normal;
  const length = Math.hypot(nx, nz) || 1;
  const dx = screen.center[0] - seat.x,
    dz = screen.center[2] - seat.z;
  const depth = Math.abs((dx * nx + dz * nz) / length);
  const side = (dx * nz - dz * nx) / length;
  return Math.round(
    (Math.abs(
      Math.atan2(side + screen.width / 2, depth) -
        Math.atan2(side - screen.width / 2, depth),
    ) *
      180) /
      Math.PI,
  );
}

export function suggestGroup(
  seats: Seat[],
  size: number,
  screen: ScreenSpec,
  preference: Preference,
) {
  const candidates: { seats: Seat[]; score: number }[] = [];
  const maxRow = Math.max(1, ...seats.map((s) => s.row));
  const maxPrice = Math.max(1, ...seats.map((s) => s.priceCents));
  for (let i = 0; i <= seats.length - size; i++) {
    const row = seats.slice(i, i + size);
    const first = row[0];
    if (
      !row.every(
        (s, j) =>
          s.row === first.row &&
          s.section === first.section &&
          s.number === first.number + j &&
          s.status === "available" &&
          !s.accessible &&
          s.sightline?.quality === "clear" &&
          (j === 0 || Math.hypot(s.x - row[j - 1].x, s.z - row[j - 1].z) < 1.4),
      )
    )
      continue;
    const edge = (s?: Seat) =>
      !s || s.section !== first.section || s.row !== first.row;
    if (preference === "Aisle" && !edge(seats[i - 1]) && !edge(seats[i + size]))
      continue;
    const score = Math.min(
      ...row.map((s) => {
        const angle = screenAngle(s, screen);
        const target = preference === "Immersive" ? 60 : 42;
        return (
          computeSeatScore(s.sightline!) -
          Math.abs(s.sightline!.offset_deg) * 0.5 -
          Math.abs(target - angle) * 0.85 -
          (preference === "Lower price" ? (s.priceCents / maxPrice) * 100 : 0) +
          (preference === "Back rows" ? (s.row / maxRow) * 45 : 0)
        );
      }),
    );
    candidates.push({ seats: row, score });
  }
  return candidates.sort((a, b) => b.score - a.score)[0]?.seats;
}
