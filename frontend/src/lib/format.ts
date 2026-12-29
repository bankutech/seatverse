export function formatMoney(cents: number, currency = "USD"): string {
  const fractionDigits = cents % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

export function formatEventDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date to be announced";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

export function formatLongDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date to be announced";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return "—";
  return meters >= 100 ? `${meters.toFixed(0)} m` : `${meters.toFixed(1)} m`;
}

export function formatAngle(degrees: number, signed = true): string {
  if (!Number.isFinite(degrees)) return "—";
  const sign = signed && degrees > 0 ? "+" : "";
  return `${sign}${degrees.toFixed(1)}°`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function percent(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}

export const CATEGORY_LABELS: Record<string, string> = {
  concert: "Concert",
  sport: "Sport",
  cinema: "Cinema",
  theatre: "Theatre",
  talk: "Talk",
  comedy: "Comedy",
  other: "Event",
};

export const VENUE_TYPE_LABELS: Record<string, string> = {
  arena: "Arena",
  stadium: "Stadium",
  cinema: "Cinema",
  theatre: "Theatre",
  auditorium: "Auditorium",
  hall: "Hall",
  custom: "Custom venue",
};

export const STATUS_LABELS: Record<string, string> = {
  available: "Available",
  selected: "Selected",
  reserved: "On hold",
  sold: "Sold",
  unavailable: "Not for sale",
};

export const QUALITY_LABELS: Record<string, string> = {
  clear: "Clear sightline",
  partial: "Partly obstructed",
  obstructed: "Obstructed",
};

export const CONFIDENCE_LABELS: Record<string, string> = {
  geometry_simulation: "Geometry simulation",
  estimated: "Estimated model",
  surveyed: "Surveyed model",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? "Event";
}

export function venueTypeLabel(venueType: string): string {
  return VENUE_TYPE_LABELS[venueType] ?? "Venue";
}

export function seatIdentity(sectionName: string, rowLabel: string, seatNumber: number): string {
  return `${sectionName}, row ${rowLabel}, seat ${seatNumber}`;
}
