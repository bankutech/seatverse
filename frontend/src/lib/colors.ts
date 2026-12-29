import * as THREE from "three";

import type { SeatStatus } from "./types";

export const SEAT_PALETTE = {
  selected: "#2563EB",
  hovered: "#86EFAC",
  reserved: "#EAB308",
  sold: "#DC2626",
  unavailable: "#4B5563",
  availableFallback: "#22C55E",
} as const;

export function mixHex(from: string, to: string, amount: number): string {
  return `#${new THREE.Color(from).lerp(new THREE.Color(to), amount).getHexString()}`;
}

/** Colour of one seat instance in the 3D venue. */
export function seatInstanceColor(
  status: SeatStatus,
  categoryColor: string | undefined,
  selected: boolean,
  hovered: boolean,
): string {
  if (selected) return SEAT_PALETTE.selected;
  if (hovered && status === "available") return SEAT_PALETTE.hovered;
  switch (status) {
    case "reserved":
      return SEAT_PALETTE.reserved;
    case "sold":
      return SEAT_PALETTE.sold;
    case "unavailable":
      return SEAT_PALETTE.unavailable;
    default:
      return mixHex(SEAT_PALETTE.availableFallback, categoryColor || SEAT_PALETTE.availableFallback, 0.25);
  }
}

export const QUALITY_COLORS: Record<string, string> = {
  clear: "#F2B24C",
  partial: "#D98B4A",
  obstructed: "#C4553B",
};
