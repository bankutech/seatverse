import { describe, expect, it } from "vitest";

import { SEAT_PALETTE, seatInstanceColor } from "./colors";
import {
  formatAngle,
  formatClock,
  formatDistance,
  formatEventDate,
  formatLongDate,
  formatMoney,
  formatNumber,
  percent,
  seatIdentity,
  venueTypeLabel,
} from "./format";

describe("format helpers", () => {
  it("formats money without decimals for whole amounts and with cents otherwise", () => {
    expect(formatMoney(18900, "USD")).toBe("$189");
    expect(formatMoney(12950, "USD")).toBe("$129.50");
    expect(formatMoney(100, "EUR")).toBe("€1");
    expect(formatMoney(12345, "USD")).toBe("$123.45");
  });

  it("formats seat metrics", () => {
    expect(formatDistance(22.64)).toBe("22.6 m");
    expect(formatDistance(121.4)).toBe("121 m");
    expect(formatDistance(Number.NaN)).toBe("—");
    expect(formatAngle(12.34)).toBe("+12.3°");
    expect(formatAngle(-79.72)).toBe("-79.7°");
    expect(formatAngle(0)).toBe("0.0°");
    expect(Number.isNaN(Number(formatDistance(Number.NaN).replace("—", "NaN")))).toBe(true);
  });

  it("formats the hold countdown as mm:ss", () => {
    expect(formatClock(480)).toBe("08:00");
    expect(formatClock(59)).toBe("00:59");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(-5)).toBe("00:00");
  });

  it("formats counts, percentages, identities and venue types", () => {
    expect(formatNumber(24160)).toBe("24,160");
    expect(percent(1, 4)).toBe(25);
    expect(percent(1, 0)).toBe(0);
    expect(seatIdentity("Section 101", "4", 12)).toBe("Section 101, row 4, seat 12");
    expect(venueTypeLabel("stadium")).toBe("Stadium");
    expect(venueTypeLabel("spaceship")).toBe("Venue");
  });

  it("includes a local timezone indicator on formatted event dates", () => {
    const short = formatEventDate("2027-01-02T20:00:00Z");
    const long = formatLongDate("2027-01-02T20:00:00Z");
    expect(short).toMatch(/(UTC|GMT|[A-Z]{2,5})/);
    expect(long).toMatch(/(UTC|GMT|[A-Z]{2,5})/);
    expect(formatEventDate("invalid")).toBe("Date to be announced");
  });
});

describe("seat instance colours", () => {
  it("gives selection, hover and non-available states fixed palette colours", () => {
    expect(seatInstanceColor("available", "#E9A13B", true, false)).toBe(SEAT_PALETTE.selected);
    expect(seatInstanceColor("available", "#E9A13B", false, true)).toBe(SEAT_PALETTE.hovered);
    expect(seatInstanceColor("reserved", "#E9A13B", false, true)).toBe(SEAT_PALETTE.reserved);
    expect(seatInstanceColor("sold", "#E9A13B", false, false)).toBe(SEAT_PALETTE.sold);
    expect(seatInstanceColor("unavailable", "#E9A13B", false, false)).toBe(SEAT_PALETTE.unavailable);
  });

  it("tints available seats from their price category but keeps two tiers distinct", () => {
    const premium = seatInstanceColor("available", "#E9A13B", false, false);
    const standard = seatInstanceColor("available", "#6FA8A0", false, false);
    const fallback = seatInstanceColor("available", undefined, false, false);
    expect(premium).toMatch(/^#[0-9a-f]{6}$/);
    expect(premium).not.toBe(standard);
    expect(premium).not.toBe("#E9A13B"); // darkened toward the ink base
    expect(fallback).toMatch(/^#[0-9a-f]{6}$/);
  });
});
