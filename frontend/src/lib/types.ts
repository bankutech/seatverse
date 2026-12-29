export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type VenueType = "arena" | "stadium" | "cinema" | "theatre" | "auditorium" | "hall" | "custom";
export type SeatStatus = "available" | "reserved" | "sold" | "unavailable";
export type DisplaySeatStatus = SeatStatus | "selected";

export interface NumberingSpec {
  start: number;
  step: number;
  direction: "ltr" | "rtl";
}

export interface ArcLayout {
  kind: "arc";
  center: Vec2;
  inner_radius: number;
  start_angle: number;
  end_angle: number;
}

export interface StraightLayout {
  kind: "straight";
  origin: Vec2;
  angle: number;
}

export interface RingLayout {
  kind: "ring";
  center: Vec2;
  inner_radius: number;
  start_angle: number;
  end_angle: number;
  facing: "inward" | "outward";
}

export type SectionLayout = ArcLayout | StraightLayout | RingLayout;

export interface SectionSpec {
  code: string;
  name: string;
  tier: string;
  price_tier?: string | null;
  layout: SectionLayout;
  rows: number;
  seats_per_row: number;
  numbering?: NumberingSpec;
  row_labels?: "numbers" | "letters";
  aisles_after?: number[];
  aisle_width?: number;
  seat_pitch?: number;
  row_depth?: number;
  row_rise?: number;
  elevation?: number;
  accessible?: { row: number; ordinals: number[] }[];
  disabled?: boolean;
}

export interface LevelSpec {
  id: string;
  name: string;
  elevation?: number;
  sections: SectionSpec[];
}

export interface StageSpec {
  label: string;
  shape: "rect" | "round" | "thrust";
  center: Vec3;
  width: number;
  depth: number;
  height: number;
  focus_height?: number;
  led_backdrop?: boolean;
}

export interface FieldSpec {
  label: string;
  shape: "oval" | "rect" | "circle";
  center: Vec2;
  radius_x: number;
  radius_z: number;
  radius: number;
  half_width: number;
  half_depth: number;
  surface: "pitch" | "turf" | "clay" | "court" | "ice";
}

export interface ScreenSpec {
  id: string;
  label: string;
  kind: "led" | "projection" | "scoreboard";
  center: Vec3;
  width: number;
  height: number;
  normal: Vec3;
  curvature?: number;
  aspect_ratio?: string | null;
}

export interface ObstructionSpec {
  id: string;
  label: string;
  kind: "balcony_overhang" | "pillar" | "roof_truss" | "wall" | "other";
  min: Vec3;
  max: Vec3;
}

export interface EnclosureSpec {
  shape: "oval" | "rect" | "bowl";
  half_width: number;
  half_depth: number;
  wall_height: number;
  roof: boolean;
  roof_height: number;
  shell_color: string;
}

export interface VenueConfig {
  schema_version: "1.0";
  type: VenueType;
  units: "meters";
  dimensions: { width: number; depth: number; height: number };
  focus?: Vec3 | null;
  stage?: StageSpec | null;
  field?: FieldSpec | null;
  screens: ScreenSpec[];
  levels: LevelSpec[];
  obstructions: ObstructionSpec[];
  enclosure: EnclosureSpec;
  notes?: string;
}

export interface Sightline {
  source: string;
  distance_m: number;
  elevation_deg: number;
  offset_deg: number;
  quality: "clear" | "partial" | "obstructed";
  rating: number;
  blocked_targets: number;
  total_targets: number;
  blockers: string[];
  primary_target: string;
  eye_height_m: number;
}

export interface Seat {
  id: number;
  code: string;
  section: string;
  sectionName: string;
  level: string;
  tier: string;
  row: number;
  rowLabel: string;
  number: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  elevation: number;
  priceKey: string;
  priceCents: number;
  status: SeatStatus;
  accessible: boolean;
  sightline: Sightline | null;
}

export interface PriceCategory {
  key: string;
  name: string;
  price_cents: number;
  color: string;
  sort_order: number;
}

export interface VenueSummary {
  id: number;
  slug: string;
  name: string;
  city: string;
  country: string;
  venue_type: VenueType;
  description: string;
  capacity: number;
  data_confidence: string;
  event_count: number;
}

export interface VenueSectionSummary {
  code: string;
  name: string;
  level_id: string;
  tier: string;
  kind: string;
  rows: number;
  seats_per_row: number;
  seat_count: number;
}

export interface VenueDetail extends VenueSummary {
  config: VenueConfig;
  model_url: string | null;
  sections: VenueSectionSummary[];
  levels: { id: string; name: string; elevation: number; section_count: number; seat_count: number }[];
  created_at: string;
  updated_at: string;
}

export interface ShowtimeSlot {
  id: string;
  time: string;
  language: string;
  format: "standard" | "imax" | "dolby" | "screenx";
  format_label: string;
  screen: string;
  status?: "available" | "filling_fast";
}

export interface EventSummary {
  id: number;
  slug: string;
  title: string;
  category: string;
  performer: string;
  starts_at: string;
  doors_open_at: string | null;
  status: "draft" | "published" | "cancelled";
  currency: string;
  venue: VenueSummary;
  price_from_cents: number | null;
  price_to_cents: number | null;
  seats_total: number;
  seats_available: number;
  inventory_version: number;
  categories: string[];
  now_showing?: boolean;
  certificate?: string;
  runtime_minutes?: number | null;
  languages?: string[];
  formats?: string[];
}

export interface EventStats {
  total: number;
  available: number;
  reserved: number;
  sold: number;
  unavailable: number;
  accessible: number;
  by_section: { code: string; name: string; total: number; available: number }[];
  by_category: Record<string, { total: number; available: number }>;
}

export interface EventDetail extends EventSummary {
  description: string;
  layout: Record<string, unknown>;
  venue: VenueDetail;
  price_categories: PriceCategory[];
  resolved_config: VenueConfig;
  stats: EventStats;
  created_at: string;
  updated_at: string;
}

export interface Inventory {
  eventId: number;
  eventSlug?: string;
  version: number;
  currency: string;
  config: VenueConfig;
  priceCategories: PriceCategory[];
  seats: Seat[];
  seatsById: Map<number, Seat>;
}

export interface User {
  id: number;
  email: string;
  display_name: string;
  role: "attendee" | "organizer" | "admin";
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  user: User;
}

export interface Reservation {
  id: number;
  event_id: number;
  seat_id: number;
  status: string;
  expires_at: string;
}

export interface ReservationBatch {
  event_id: number;
  expires_at: string;
  reservations: Reservation[];
}

export interface BookingSeat {
  seat_id: number;
  seat_code: string;
  section_code: string;
  section_name: string;
  row_label: string;
  seat_number: number;
  price_cents: number;
}

export interface Booking {
  id: number;
  reference: string;
  status: string;
  subtotal_cents: number;
  fees_cents: number;
  total_cents: number;
  currency: string;
  payment_provider: string;
  created_at: string;
  event: EventSummary;
  seats: BookingSeat[];
  checked_in_at: string | null;
  holder_name: string;
  holder_email: string;
  ticket_token?: string;
}

export interface Desk {
  sales: { title: string; currency: string; tickets: number; revenue_cents: number }[];
  bookings: Booking[];
}

export interface LayoutPreview {
  total_seats: number;
  accessible_seats: number;
  sections: Record<string, unknown>[];
  levels: { id: string; section_count: number; seat_count: number }[];
  sample_seats: {
    code: string;
    section_code: string;
    section_name: string;
    level_id: string;
    tier: string;
    row_index: number;
    row_label: string;
    seat_number: number;
    x: number;
    y: number;
    z: number;
    rot_y: number;
    elevation: number;
    accessible: boolean;
  }[];
  resolved_config: VenueConfig;
}

export interface PaymentIntent {
  intent_ref: string;
  event_id: number;
  booking_id: number | null;
  reservation_ids: number[];
  amount_cents: number;
  currency: string;
  provider: string;
  provider_intent_id: string | null;
  status: string;
  failure_reason: string | null;
  expires_at: string;
  created_at: string;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  errors?: { loc: string[]; msg: string }[];
  [key: string]: unknown;
}
