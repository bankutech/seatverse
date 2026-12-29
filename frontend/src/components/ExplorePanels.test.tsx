import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Inventory, PriceCategory, Seat, Sightline, VenueConfig } from "../lib/types";
import { CinemaDock } from "./CinemaDock";
import { SeatIndexPanel, SeatPlate, SelectionTray, ViewFinder } from "./ExplorePanels";

const category: PriceCategory = { key: "premium", name: "Front floor & bowl sides", price_cents: 18900, color: "#E9A13B", sort_order: 0 };

const sight: Sightline = {
  source: "geometry_simulation",
  distance_m: 22.6,
  elevation_deg: 0.9,
  offset_deg: -12.4,
  quality: "clear",
  rating: 4,
  blocked_targets: 0,
  total_targets: 4,
  blockers: [],
  primary_target: "Stage centre",
  eye_height_m: 1.15,
};

function makeSeat(id: number, overrides: Partial<Seat> = {}): Seat {
  return {
    id,
    code: `101-R01-S00${id}`,
    section: "101",
    sectionName: "Section 101",
    level: "floor",
    tier: "premium",
    row: 0,
    rowLabel: "1",
    number: id,
    x: 0,
    y: 2,
    z: 20,
    rotY: Math.PI,
    elevation: 2,
    priceKey: "premium",
    priceCents: 18900,
    status: "available",
    accessible: false,
    sightline: sight,
    ...overrides,
  };
}

describe("SeatPlate", () => {
  it("shows an orbit hint when nothing is hovered", () => {
    render(<SeatPlate seat={null} category={undefined} currency="USD" selected={false} inCompare={false} onView={vi.fn()} onToggleCompare={vi.fn()} />);
    expect(screen.getByText(/drag to orbit/i)).toBeInTheDocument();
  });

  it("shows seat identity, price, sightline metrics and fires its actions", () => {
    const seat = makeSeat(12, { accessible: true });
    const onView = vi.fn();
    const onToggleCompare = vi.fn();
    render(<SeatPlate seat={seat} category={category} currency="USD" selected={false} inCompare={false} onView={onView} onToggleCompare={onToggleCompare} />);
    const plate = screen.getByTestId("seat-plate");
    expect(within(plate).getByText("Section 101, row 1, seat 12")).toBeInTheDocument();
    expect(within(plate).getByText("$189")).toBeInTheDocument();
    expect(within(plate).getByText("Available")).toBeInTheDocument();
    expect(within(plate).getByText("Front floor & bowl sides")).toBeInTheDocument();
    expect(within(plate).getByText("Access unverified")).toBeInTheDocument();
    expect(within(plate).getByText("22.6 m")).toBeInTheDocument();
    expect(within(plate).getByText("Clear sightline")).toBeInTheDocument();
    expect(within(plate).getByLabelText("4 out of 5")).toBeInTheDocument();

    fireEvent.click(within(plate).getByRole("button", { name: /see the view/i }));
    expect(onView).toHaveBeenCalledWith(seat);
    fireEvent.click(within(plate).getByRole("button", { name: /add to compare/i }));
    expect(onToggleCompare).toHaveBeenCalledWith(seat);
  });

  it("offers no compare action for seats that are not available", () => {
    const seat = makeSeat(3, { status: "sold" });
    render(<SeatPlate seat={seat} category={category} currency="USD" selected={false} inCompare={false} onView={vi.fn()} onToggleCompare={vi.fn()} />);
    expect(screen.getByRole("button", { name: /see the view/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /compare/i })).not.toBeInTheDocument();
    expect(screen.getByText("Sold")).toBeInTheDocument();
  });
});

describe("ViewFinder", () => {
  it("shows the seat view data and selection controls", () => {
    const seat = makeSeat(4);
    const onSelect = vi.fn();
    const onExit = vi.fn();
    render(
      <ViewFinder seat={seat} category={category} currency="USD" selected={false} inCompare={false} onSelect={onSelect} onToggleCompare={vi.fn()} onExit={onExit} />,
    );
    const view = screen.getByTestId("viewfinder");
    expect(within(view).getByText("Your view from")).toBeInTheDocument();
    expect(within(view).getByText("Section 101, row 1, seat 4")).toBeInTheDocument();
    expect(within(view).getByText("-12.4°")).toBeInTheDocument();
    expect(within(view).getByText("+0.9°")).toBeInTheDocument();
    expect(within(view).getByText(/geometry-based preview: camera at 1.15 m seated eye height/i)).toBeInTheDocument();

    fireEvent.click(within(view).getByRole("button", { name: /select this seat/i }));
    expect(onSelect).toHaveBeenCalledWith(seat);
    fireEvent.click(within(view).getByRole("button", { name: /back to venue/i }));
    expect(onExit).toHaveBeenCalled();
  });

  it("shows an in-selection state for selected seats and blocks unavailable ones", () => {
    const { rerender } = render(
      <ViewFinder seat={makeSeat(4)} category={category} currency="USD" selected inCompare onSelect={vi.fn()} onToggleCompare={vi.fn()} onExit={vi.fn()} />,
    );
    expect(screen.getByText("In your selection")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove seat/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /in compare/i })).toBeInTheDocument();

    rerender(
      <ViewFinder seat={makeSeat(4, { status: "reserved" })} category={category} currency="USD" selected={false} inCompare={false} onSelect={vi.fn()} onToggleCompare={vi.fn()} onExit={vi.fn()} />,
    );
    expect(screen.getByText(/this seat is on hold/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /select this seat/i })).not.toBeInTheDocument();
  });
});

describe("SelectionTray", () => {
  it("lists selected seats with a running total and fires actions", () => {
    const onHold = vi.fn();
    const onRemove = vi.fn();
    const onCompare = vi.fn();
    render(
      <SelectionTray
        seats={[makeSeat(1), makeSeat(2, { rowLabel: "2", number: 5, priceCents: 12900 })]}
        currency="USD"
        busy={false}
        compareCount={2}
        onRemove={onRemove}
        onClear={vi.fn()}
        onHold={onHold}
        onCompare={onCompare}
      />,
    );
    const tray = screen.getByTestId("selection-tray");
    expect(within(tray).getByText("2 seats")).toBeInTheDocument();
    expect(within(tray).getByText("$318")).toBeInTheDocument();
    fireEvent.click(within(tray).getByRole("button", { name: /hold 2 seats/i }));
    expect(onHold).toHaveBeenCalled();
    fireEvent.click(within(tray).getByRole("button", { name: /compare \(2\)/i }));
    expect(onCompare).toHaveBeenCalled();
    fireEvent.click(within(tray).getByRole("button", { name: /remove section 101, row 1, seat 1/i }));
    expect(onRemove).toHaveBeenCalledWith(1);
  });

  it("shows an invitation when the selection is empty and respects busy", () => {
    const { rerender } = render(
      <SelectionTray seats={[]} currency="USD" busy={false} compareCount={0} onRemove={vi.fn()} onClear={vi.fn()} onHold={vi.fn()} onCompare={vi.fn()} />,
    );
    expect(screen.getByText(/no seats selected yet/i)).toBeInTheDocument();
    rerender(
      <SelectionTray seats={[makeSeat(1)]} currency="USD" busy compareCount={0} onRemove={vi.fn()} onClear={vi.fn()} onHold={vi.fn()} onCompare={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: /holding/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^compare$/i })).toBeDisabled();
  });
});

describe("SeatIndexPanel", () => {
  function inventory(): Inventory {
    const seats = [
      makeSeat(1),
      makeSeat(2, { status: "sold" }),
      makeSeat(3, { row: 1, rowLabel: "2", number: 1 }),
      makeSeat(4, { section: "102", sectionName: "Section 102", row: 0, rowLabel: "1", number: 1, accessible: true }),
    ];
    return {
      eventId: 1,
      version: 1,
      currency: "USD",
      config: {} as VenueConfig,
      priceCategories: [category],
      seats,
      seatsById: new Map(seats.map((seat) => [seat.id, seat])),
    };
  }

  it("groups seats by section and row and only offers available seats as buttons", () => {
    const onToggleSeat = vi.fn();
    render(
      <SeatIndexPanel inventory={inventory()} selectedIds={[3]} previewSeatId={3} onToggleSeat={onToggleSeat} onClose={vi.fn()} />,
    );
    // Section 101 is shown first: row 1 has seats 1 (available) and 2 (sold)
    const buttons = screen.getAllByRole("button");
    const seat1 = screen.getByRole("button", { name: /seat 1/i });
    expect(seat1).toHaveAttribute("data-seat-code", "101-R01-S001");
    expect(buttons.some((button) => button.getAttribute("data-seat-code") === "101-R01-S002")).toBe(false);
    // Row 2 holds the selected seat 3; switch rows with the row chips
    fireEvent.click(screen.getByRole("button", { name: "Row 2" }));
    const seat3 = screen.getByRole("button", { name: /seat 1, row 2/i });
    expect(seat3).toHaveAttribute("data-seat-code", "101-R01-S003");
    expect(seat3).toHaveAttribute("aria-pressed", "true");
    expect(seat3.className).toContain("is-viewing");

    fireEvent.click(seat3);
    expect(onToggleSeat).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "Row 1" }));
    fireEvent.click(screen.getByRole("button", { name: /seat 1,/i }));
    expect(onToggleSeat).toHaveBeenCalledWith(1);
  });
});

describe("CinemaDock", () => {
  it("displays seat pill, score ring, best-seat jump, trailer play, and format cycle", () => {
    const seat = makeSeat(7, { rowLabel: "M", number: 13 });
    const onJumpBestSeat = vi.fn();
    const onCycleFormat = vi.fn();
    const onToggleTrailer = vi.fn();
    render(
      <CinemaDock
        activeSeat={seat}
        bestSeat={seat}
        format="imax"
        trailerId="uYPbbksJxIg"
        trailerOpen={false}
        trailerMuted={false}
        isFullscreen={false}
        onOpenSeatIndex={vi.fn()}
        onJumpBestSeat={onJumpBestSeat}
        onCycleFormat={onCycleFormat}
        onToggleTrailer={onToggleTrailer}
        onToggleMute={vi.fn()}
        onToggleFullscreen={vi.fn()}
        onToggleControls={vi.fn()}
      />,
    );
    expect(screen.getByText("Seat M13")).toBeInTheDocument();
    expect(screen.getByLabelText(/seat score \d+ out of 100/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /jump to best seat/i }));
    expect(onJumpBestSeat).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /watch trailer/i }));
    expect(onToggleTrailer).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /imax/i }));
    expect(onCycleFormat).toHaveBeenCalledWith("dolby");
  });
});
