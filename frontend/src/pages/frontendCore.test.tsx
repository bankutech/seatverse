import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "../components/SiteHeader";
import { ApiError, api } from "../lib/api";
import { loadHold, saveHold } from "../lib/hold";
import type { Booking, EventDetail, EventSummary, User, VenueSummary } from "../lib/types";
import { useAuthStore } from "../store/auth";
import { CheckoutPage } from "./CheckoutPage";
import { EventDetailPage } from "./EventDetailPage";
import { EventsPage } from "./EventsPage";
import { ManagePage } from "./ManagePage";

const VENUE: VenueSummary = {
  id: 1,
  slug: "aurora-arena",
  name: "Aurora Arena",
  city: "London",
  country: "UK",
  venue_type: "arena",
  description: "Main test arena.",
  capacity: 8340,
  data_confidence: "simulated",
  event_count: 1,
};

function makeEvent(id: number, overrides: Partial<EventSummary> = {}): EventSummary {
  return {
    id,
    slug: `event-${id}`,
    title: `Event ${id}`,
    category: "concert",
    performer: `Performer ${id}`,
    starts_at: "2027-05-01T19:30:00Z",
    doors_open_at: "2027-05-01T18:30:00Z",
    status: "published",
    currency: "USD",
    venue: VENUE,
    price_from_cents: 5000,
    price_to_cents: 18000,
    seats_total: 8340,
    seats_available: 4000,
    inventory_version: 1,
    categories: ["premium", "standard"],
    ...overrides,
  };
}

describe("frontend core reliability, skeletons, cookie auth, and admin UI", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("cancels stale EventsPage filter requests with AbortController and renders skeleton cards while loading", async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst!: (list: EventSummary[]) => void;
    let resolveSecond!: (list: EventSummary[]) => void;

    const listSpy = vi
      .spyOn(api, "listEvents")
      .mockImplementationOnce((_, options) => {
        if (options?.signal) signals.push(options.signal);
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockImplementationOnce((_, options) => {
        if (options?.signal) signals.push(options.signal);
        return new Promise((resolve) => {
          resolveSecond = resolve;
        });
      });

    render(
      <MemoryRouter initialEntries={["/events"]}>
        <EventsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("status", { name: /loading events/i })).toBeInTheDocument();
    expect(document.querySelectorAll(".sv-skeleton-line").length).toBeGreaterThan(8);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Cinema" }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Resolve the newer request first, then resolve the stale first request — stale data must never win.
    resolveSecond([makeEvent(2, { title: "Night Train to Oslo", category: "cinema" })]);
    await waitFor(() => expect(screen.getByText("Night Train to Oslo")).toBeInTheDocument());

    resolveFirst([makeEvent(1, { title: "Stale Concert Event" })]);
    await waitFor(() => expect(screen.queryByText("Stale Concert Event")).not.toBeInTheDocument());
    expect(screen.getByText("Night Train to Oslo")).toBeInTheDocument();
  });

  it("renders a dimension-matched skeleton in EventDetailPage while loading", async () => {
    let resolveDetail!: (data: EventDetail) => void;
    vi.spyOn(api, "getEvent").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        }),
    );

    render(
      <MemoryRouter initialEntries={["/events/aurora-afterglow"]}>
        <Routes>
          <Route path="/events/:slug" element={<EventDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("status", { name: /loading event/i })).toBeInTheDocument();
    expect(document.querySelectorAll(".sv-skeleton-line").length).toBeGreaterThan(4);

    resolveDetail({
      ...makeEvent(1, { slug: "aurora-afterglow", title: "Aurora Afterglow" }),
      description: "Live test performance.",
      layout: {},
      venue: {
        ...VENUE,
        config: {
          schema_version: "1.0",
          type: "arena",
          units: "meters",
          dimensions: { width: 100, depth: 100, height: 30 },
          screens: [],
          levels: [],
          obstructions: [],
          enclosure: {
            shape: "oval",
            half_width: 50,
            half_depth: 50,
            wall_height: 20,
            roof: true,
            roof_height: 25,
            shell_color: "#11181c",
          },
        },
        model_url: null,
        sections: [],
        levels: [{ id: "floor", name: "Floor", elevation: 0, section_count: 2, seat_count: 200 }],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      price_categories: [{ key: "premium", name: "Premium", price_cents: 12000, color: "#E9A13B", sort_order: 0 }],
      resolved_config: {
        schema_version: "1.0",
        type: "arena",
        units: "meters",
        dimensions: { width: 100, depth: 100, height: 30 },
        screens: [],
        levels: [],
        obstructions: [],
        enclosure: {
          shape: "oval",
          half_width: 50,
          half_depth: 50,
          wall_height: 20,
          roof: true,
          roof_height: 25,
          shell_color: "#11181c",
        },
      },
      stats: {
        total: 8340,
        available: 4000,
        reserved: 100,
        sold: 4240,
        unavailable: 0,
        accessible: 40,
        by_section: [],
        by_category: { premium: { total: 200, available: 120 } },
      },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    await waitFor(() => expect(screen.getByRole("heading", { name: "Aurora Afterglow" })).toBeInTheDocument());
  });

  it("allows cookie checkout and reuses Idempotency-Key after remount", async () => {
    const attendee: User = {
      id: 42,
      email: "cookie@seatverse.dev",
      display_name: "Cookie User",
      role: "attendee",
      created_at: "2026-01-01T00:00:00Z",
    };
    useAuthStore.setState({ token: null, user: attendee, expiresAt: "2099-01-01T00:00:00Z", hydrated: true });

    saveHold({
      eventId: 5,
      eventSlug: "aurora-afterglow",
      eventTitle: "Aurora Afterglow",
      venueName: "Aurora Arena",
      startsAt: "2027-05-01T19:30:00Z",
      expiresAt: "2099-01-01T00:00:00Z",
      currency: "USD",
      reservationIds: [101, 102],
      seats: [{ seatId: 1, code: "101-R01-S001", sectionName: "Section 101", rowLabel: "1", number: 1, priceCents: 9000 }],
    });

    const bookingSpy = vi
      .spyOn(api, "confirmBooking")
      .mockRejectedValueOnce(new ApiError(503, "unavailable", "Temporary error, retry."))
      .mockResolvedValueOnce({
        id: 88,
        reference: "SV-RETRY123",
        status: "confirmed",
        subtotal_cents: 9000,
        fees_cents: 0,
        total_cents: 9000,
        currency: "USD",
        payment_provider: "demo",
        created_at: "2026-12-01T00:00:00Z",
        event: makeEvent(5),
        seats: [],
        checked_in_at: null,
        holder_name: attendee.display_name,
        holder_email: attendee.email,
      } as Booking);

    const first = render(
      <MemoryRouter initialEntries={["/checkout"]}>
        <Routes>
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/bookings/:reference" element={<div>Confirmed page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const confirmBtn = screen.getByRole("button", { name: /confirm booking/i });
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Temporary error, retry."));

    first.unmount();
    render(
      <MemoryRouter initialEntries={["/checkout"]}>
        <Routes>
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/bookings/:reference" element={<div>Confirmed page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /confirm booking/i }));
    await waitFor(() => expect(screen.getByText("Confirmed page")).toBeInTheDocument());

    expect(bookingSpy).toHaveBeenCalledTimes(2);
    expect(bookingSpy.mock.calls[0][1]).toBeNull();
    expect(bookingSpy.mock.calls[0][2]).toBeTruthy();
    expect(bookingSpy.mock.calls[1][2]).toBe(bookingSpy.mock.calls[0][2]);
    expect(loadHold()).toBeNull();
  });

  it("retains the hold if a release is unverified and allows a safe retry", async () => {
    useAuthStore.setState({
      token: null, hydrated: true, expiresAt: "2099-01-01T00:00:00Z",
      user: { id: 42, email: "cookie@seatverse.dev", display_name: "Cookie User", role: "attendee", created_at: "2026-01-01T00:00:00Z" },
    });
    saveHold({
      eventId: 5, eventSlug: "aurora-afterglow", eventTitle: "Aurora Afterglow", venueName: "Aurora Arena",
      startsAt: "2027-05-01T19:30:00Z", expiresAt: "2099-01-01T00:00:00Z", currency: "USD",
      reservationIds: [101, 102],
      seats: [{ seatId: 1, code: "101-R01-S001", sectionName: "Section 101", rowLabel: "1", number: 1, priceCents: 9000 }],
    });
    const release = vi.spyOn(api, "releaseReservation")
      .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError(503, "unavailable", "Network error"))
      .mockResolvedValue(undefined);
    const first = render(
      <MemoryRouter initialEntries={["/checkout"]}>
        <Routes><Route path="/checkout" element={<CheckoutPage />} /><Route path="/events/:slug/explore" element={<div>Seat map</div>} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /release these seats/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("could not be verified"));
    expect(loadHold()?.releasePending).toBe(true);
    expect(screen.getByRole("button", { name: /confirm booking/i })).toBeDisabled();

    first.unmount();
    render(
      <MemoryRouter initialEntries={["/checkout"]}>
        <Routes><Route path="/checkout" element={<CheckoutPage />} /><Route path="/events/:slug/explore" element={<div>Seat map</div>} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: /confirm booking/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /retry releasing seats/i }));
    await waitFor(() => expect(screen.getByText("Seat map")).toBeInTheDocument());
    expect(release).toHaveBeenCalledTimes(4);
    expect(loadHold()).toBeNull();
  });

  it("renders Admin Users & Role Management in ManagePage and patches role updates", async () => {
    const admin: User = {
      id: 1,
      email: "admin@seatverse.dev",
      display_name: "Site Admin",
      role: "admin",
      created_at: "2026-01-01T00:00:00Z",
    };
    const attendee: User = {
      id: 2,
      email: "demo@seatverse.dev",
      display_name: "Demo Attendee",
      role: "attendee",
      created_at: "2026-01-02T00:00:00Z",
    };
    useAuthStore.setState({ token: null, user: admin, expiresAt: "2099-01-01T00:00:00Z", hydrated: true });

    vi.spyOn(api, "myVenues").mockResolvedValueOnce([]);
    vi.spyOn(api, "myEvents").mockResolvedValueOnce([]);
    vi.spyOn(api, "users").mockResolvedValueOnce([admin, attendee]);
    const setRoleSpy = vi.spyOn(api, "setRole").mockResolvedValueOnce({ ...attendee, role: "organizer" });

    render(
      <MemoryRouter initialEntries={["/manage"]}>
        <ManagePage />
      </MemoryRouter>,
    );

    const table = await screen.findByRole("table", { name: /users and roles/i });
    expect(within(table).getByText("admin@seatverse.dev")).toBeInTheDocument();
    expect(within(table).getByText("demo@seatverse.dev")).toBeInTheDocument();

    const selfSelect = within(table).getByLabelText("Role for admin@seatverse.dev");
    expect(selfSelect).toBeDisabled();

    const attendeeSelect = within(table).getByLabelText("Role for demo@seatverse.dev");
    expect(attendeeSelect).toHaveValue("attendee");
    fireEvent.change(attendeeSelect, { target: { value: "organizer" } });

    await waitFor(() => expect(setRoleSpy).toHaveBeenCalledWith(2, "organizer", null));
    await waitFor(() => expect(screen.getByText(/updated demo@seatverse.dev to organizer/i)).toBeInTheDocument());
    expect(attendeeSelect).toHaveValue("organizer");
  });

  it("hydrates session on SiteHeader mount and calls POST /api/auth/logout on sign out", async () => {
    const admin: User = {
      id: 1,
      email: "admin@seatverse.dev",
      display_name: "Site Admin",
      role: "admin",
      created_at: "2026-01-01T00:00:00Z",
    };
    vi.spyOn(api, "me").mockResolvedValueOnce(admin);
    const logoutSpy = vi.spyOn(api, "logout").mockResolvedValueOnce(undefined);

    render(
      <MemoryRouter initialEntries={["/events"]}>
        <SiteHeader />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Site Admin")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("link", { name: /sign in/i })).toBeInTheDocument());
  });

  it("renders movie languages, showtime language filters, and YouTube trailer on EventDetailPage", async () => {
    vi.spyOn(api, "getEvent").mockResolvedValueOnce({
      ...makeEvent(9, {
        slug: "night-train-to-oslo",
        title: "Night Train to Oslo",
        category: "cinema",
        now_showing: true,
        certificate: "U/A",
        runtime_minutes: 138,
        languages: ["English", "Hindi"],
        formats: ["2D", "IMAX"],
      }),
      description: "Cinema screening.",
      layout: {
        now_showing: true,
        certificate: "U/A",
        runtime_minutes: 138,
        languages: ["English", "Hindi"],
        formats: ["2D", "IMAX"],
        trailer_youtube_id: "uYPbbksJxIg",
        showtimes: [
          { id: "1030-en", time: "10:30 AM", language: "English", format: "standard", format_label: "2D", screen: "Audi 1", status: "available" },
          { id: "1815-hi", time: "06:15 PM", language: "Hindi", format: "imax", format_label: "IMAX 3D", screen: "IMAX Hall", status: "filling_fast" },
        ],
      },
      venue: {
        ...VENUE,
        venue_type: "cinema",
        config: {
          schema_version: "1.0",
          type: "cinema",
          units: "meters",
          dimensions: { width: 20, depth: 20, height: 10 },
          screens: [],
          levels: [],
          obstructions: [],
          enclosure: { shape: "rect", half_width: 10, half_depth: 10, wall_height: 8, roof: true, roof_height: 8, shell_color: "#11181c" },
        },
        model_url: null,
        sections: [],
        levels: [],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      price_categories: [{ key: "premium", name: "Centre", price_cents: 1800, color: "#E9A13B", sort_order: 0 }],
      resolved_config: {
        schema_version: "1.0",
        type: "cinema",
        units: "meters",
        dimensions: { width: 20, depth: 20, height: 10 },
        screens: [],
        levels: [],
        obstructions: [],
        enclosure: { shape: "rect", half_width: 10, half_depth: 10, wall_height: 8, roof: true, roof_height: 8, shell_color: "#11181c" },
      },
      stats: { total: 100, available: 80, reserved: 0, sold: 20, unavailable: 0, accessible: 4, by_section: [], by_category: {} },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(
      <MemoryRouter initialEntries={["/events/night-train-to-oslo"]}>
        <Routes>
          <Route path="/events/:slug" element={<EventDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Fictional event.*Demonstration only/)).toBeInTheDocument());
    expect(screen.queryByText("Now Showing")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Preview only/)).toHaveLength(2);
    expect(screen.queryByText(/Filling fast/)).not.toBeInTheDocument();
    expect(screen.getByText("U/A")).toBeInTheDocument();
    expect(screen.getByText("2h 18m")).toBeInTheDocument();
    expect(screen.getByText("English, Hindi")).toBeInTheDocument();
    expect(screen.getByText("10:30 AM")).toBeInTheDocument();
    expect(screen.getByText("06:15 PM")).toBeInTheDocument();

    // Filter showtimes by Hindi
    fireEvent.click(screen.getByRole("button", { name: "Hindi" }));
    expect(screen.queryByText("10:30 AM")).not.toBeInTheDocument();
    expect(screen.getByText("06:15 PM")).toBeInTheDocument();

    // Open YouTube trailer iframe safely
    fireEvent.click(screen.getByRole("button", { name: /watch trailer/i }));
    const iframe = screen.getByTitle("Night Train to Oslo trailer") as HTMLIFrameElement;
    expect(iframe.src).toContain("https://www.youtube-nocookie.com/embed/uYPbbksJxIg");

    // Decision Ladder renders WHAT / HOW / WHERE / WHEN / WHETHER
    expect(screen.getByText("WHAT")).toBeInTheDocument();
    expect(screen.getByText("HOW")).toBeInTheDocument();
    expect(screen.getByText("WHERE")).toBeInTheDocument();
    expect(screen.getByText("WHEN")).toBeInTheDocument();
    expect(screen.getByText("WHETHER")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dolby Cinema" }));
    expect(screen.getByText(/preview dolby cinema in 3d/i)).toBeInTheDocument();
  });
});
