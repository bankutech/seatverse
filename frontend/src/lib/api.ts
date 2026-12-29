import { hasFieldWithScoreboard } from "../venue-engine/camera";
import { evaluateSightline, obstructionBoxes, viewingTargets } from "../venue-engine/sightlines";
import type {
  AuthResponse,
  Booking,
  Desk,
  EventDetail,
  EventSummary,
  Inventory,
  LayoutPreview,
  PaymentIntent,
  ReservationBatch,
  Seat,
  SeatStatus,
  User,
  VenueConfig,
  VenueDetail,
  VenueSummary,
} from "./types";

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? "/api").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  errors?: { loc: string[]; msg: string }[];
  extra: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    errors?: { loc: string[]; msg: string }[],
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.extra = extra;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  idempotencyKey?: string;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function errorFromResponse(status: number, data: unknown): ApiError {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as { code?: string; message?: string; errors?: { loc: string[]; msg: string }[] } & Record<string, unknown>;
    return new ApiError(status, d.code ?? "error", d.message ?? "Request failed.", d.errors, d);
  }
  if (typeof detail === "string") return new ApiError(status, "http_error", detail);
  return new ApiError(status, "http_error", `Request failed (${status}).`);
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Requested-With": "SeatVerse",
    ...(options.headers ?? {}),
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers,
      credentials: "include",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Cannot reach the SeatVerse API. Check that the backend is running.");
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) throw errorFromResponse(response.status, data);
  return data as T;
}

function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

// ----------------------------------------------------------------------------- inventory

export function decodeInventory(raw: any): Inventory {
  const columns: string[] = raw.columns;
  const config = raw.config as VenueConfig;
  const seats: Seat[] = (raw.seats as unknown[][]).map((row) => {
    const seat: Record<string, unknown> = {};
    for (let i = 0; i < columns.length; i += 1) seat[columns[i]] = row[i];
    return seat as unknown as Seat;
  });
  // Repair legacy scoreboard estimates in memory without regenerating booked seats.
  if (hasFieldWithScoreboard(config)) {
    const targets = viewingTargets(config);
    const boxes = obstructionBoxes(config);
    for (const seat of seats) {
      if (seat.sightline?.primary_target === config.screens[0].label) {
        seat.sightline = evaluateSightline(seat, targets, boxes);
      }
    }
  }
  return {
    eventId: raw.event_id,
    version: raw.inventory_version,
    currency: raw.currency,
    config,
    priceCategories: raw.price_categories,
    seats,
    seatsById: new Map(seats.map((seat) => [seat.id, seat])),
  };
}

export interface InventoryFetch {
  inventory: Inventory | null;
  etag: string | null;
  notModified: boolean;
}

export async function fetchInventory(
  eventId: number,
  options: { token?: string | null; etag?: string | null; signal?: AbortSignal } = {},
): Promise<InventoryFetch> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Requested-With": "SeatVerse",
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.etag) headers["If-None-Match"] = options.etag;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/events/${eventId}/seats`, {
      headers,
      credentials: "include",
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Cannot reach the SeatVerse API. Check that the backend is running.");
  }
  if (response.status === 304) return { inventory: null, etag: options.etag ?? null, notModified: true };
  if (!response.ok) {
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    throw errorFromResponse(response.status, data);
  }
  const raw = await response.json();
  return { inventory: decodeInventory(raw), etag: response.headers.get("etag"), notModified: false };
}

export function eventSocketUrl(eventId: number): string {
  const base = API_BASE.startsWith("http") ? API_BASE : `${window.location.origin}${API_BASE}`;
  return `${base.replace(/^http/, "ws")}/ws/events/${eventId}`;
}

// ----------------------------------------------------------------------------- endpoints

export interface SeatStatusChange {
  seat_id: number;
  status: SeatStatus;
}

function reserveSeatsRequest(
  eventId: number,
  seatIds: number[],
  token?: string | null,
  idempotencyKey?: string,
): Promise<ReservationBatch> {
  return request<ReservationBatch>(`/events/${eventId}/reservations`, {
    method: "POST",
    body: { seat_ids: seatIds },
    token,
    idempotencyKey,
  });
}

function createBookingRequest(
  reservationIds: number[],
  token?: string | null,
  idempotencyKey?: string,
): Promise<Booking> {
  return request<Booking>("/bookings", {
    method: "POST",
    body: { reservation_ids: reservationIds },
    token,
    idempotencyKey,
  });
}

export const api = {
  listEvents: (
    params: { category?: string; q?: string; venue?: string; include_past?: boolean; limit?: number } = {},
    options: { signal?: AbortSignal } = {},
  ) => request<EventSummary[]>(`/events${query(params)}`, { signal: options.signal }),
  getEvent: (slug: string, token?: string | null, options: { signal?: AbortSignal } = {}) =>
    request<EventDetail>(`/events/${encodeURIComponent(slug)}`, { token, signal: options.signal }),
  listVenues: (params: { q?: string; venue_type?: string } = {}, options: { signal?: AbortSignal } = {}) =>
    request<VenueSummary[]>(`/venues${query(params)}`, { signal: options.signal }),
  getVenue: (slug: string, options: { signal?: AbortSignal } = {}) =>
    request<VenueDetail>(`/venues/${encodeURIComponent(slug)}`, { signal: options.signal }),
  previewVenue: (config: unknown, layout: unknown, token?: string | null) =>
    request<LayoutPreview>("/venues/preview", { method: "POST", body: { config, layout }, token }),
  createVenue: (payload: unknown, token?: string | null) =>
    request<VenueDetail>("/venues", { method: "POST", body: payload, token }),
  updateVenue: (venueId: number, payload: unknown, token?: string | null) =>
    request<VenueDetail>(`/venues/${venueId}`, { method: "PUT", body: payload, token }),
  createEvent: (payload: unknown, token?: string | null) =>
    request<EventDetail>("/events", { method: "POST", body: payload, token }),
  updateEvent: (eventId: number, payload: unknown, token?: string | null) =>
    request<EventDetail>(`/events/${eventId}`, { method: "PUT", body: payload, token }),
  setEventStatus: (eventId: number, status: "draft" | "published" | "cancelled", token?: string | null) =>
    request<EventDetail>(`/events/${eventId}/status`, { method: "PATCH", body: { status }, token }),
  regenerateInventory: (eventId: number, token?: string | null) =>
    request<EventDetail>(`/events/${eventId}/inventory/regenerate`, { method: "POST", token }),
  myEvents: (token?: string | null) => request<EventSummary[]>("/me/events", { token }),
  myVenues: (token?: string | null) => request<VenueSummary[]>("/me/venues", { token }),

  register: (email: string, password: string, displayName: string) =>
    request<AuthResponse>("/auth/register", { method: "POST", body: { email, password, display_name: displayName } }),
  login: (email: string, password: string) =>
    request<AuthResponse>("/auth/login", { method: "POST", body: { email, password } }),
  logout: (token?: string | null) => request<void>("/auth/logout", { method: "POST", token }),
  me: (token?: string | null) => request<User | null>("/auth/session", { token }),

  reserve: reserveSeatsRequest,
  reserveSeats: reserveSeatsRequest,
  releaseReservation: (reservationId: number, token?: string | null) =>
    request<void>(`/reservations/${reservationId}`, { method: "DELETE", token }),
  confirmBooking: createBookingRequest,
  createBooking: createBookingRequest,
  createPaymentIntent: (reservationIds: number[], token?: string | null, idempotencyKey?: string) =>
    request<PaymentIntent>("/payments/intents", {
      method: "POST",
      body: { reservation_ids: reservationIds },
      token,
      idempotencyKey,
    }),
  getPaymentIntent: (intentRef: string, token?: string | null) =>
    request<PaymentIntent>(`/payments/intents/${encodeURIComponent(intentRef)}`, { token }),
  myBookings: (token?: string | null) => request<Booking[]>("/me/bookings", { token }),
  cancelBooking: (reference: string, token?: string | null) =>
    request<Booking>(`/bookings/${encodeURIComponent(reference)}/cancel`, { method: "POST", token }),
  checkIn: (reference: string, token?: string | null) =>
    request<Booking>(`/bookings/${encodeURIComponent(reference)}/check-in`, { method: "POST", token }),
  desk: (q: string, token?: string | null) => request<Desk>(`/desk${query({ q })}`, { token }),
  users: (token?: string | null) => request<User[]>("/admin/users", { token }),
  setRole: (userId: number, role: User["role"], token?: string | null) =>
    request<User>(`/admin/users/${userId}`, { method: "PATCH", body: { role }, token }),
  getBooking: (reference: string, token?: string | null) =>
    request<Booking>(`/bookings/${encodeURIComponent(reference)}`, { token }),
};
