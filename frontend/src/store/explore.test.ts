import { beforeEach, describe, expect, it } from "vitest";

import type { Inventory, Seat, VenueConfig } from "../lib/types";
import { MAX_COMPARE_SEATS, MAX_SELECTED_SEATS, useExploreStore } from "./explore";

function seat(id: number, status: Seat["status"] = "available"): Seat {
  return {
    id,
    code: `101-R01-S${String(id).padStart(3, "0")}`,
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
    status,
    accessible: false,
    sightline: null,
  };
}

function inventory(eventId: number, seats: Seat[]): Inventory {
  return {
    eventId,
    version: 1,
    currency: "USD",
    config: {} as VenueConfig,
    priceCategories: [],
    seats,
    seatsById: new Map(seats.map((item) => [item.id, item])),
  };
}

function reset() {
  sessionStorage.clear();
  localStorage.clear();
  useExploreStore.setState({
    eventId: null,
    inventory: null,
    status: "idle",
    error: null,
    selectedIds: [],
    hoveredId: null,
    previewSeatId: null,
    compare: { eventId: null, eventSlug: null, seatIds: [] },
    notice: null,
  });
}

describe("explore store", () => {
  beforeEach(() => {
    localStorage.clear();
    reset();
  });

  it("selecting an available seat adds it without moving the camera", () => {
    const state = useExploreStore.getState();
    state.setInventory(inventory(1, [seat(1), seat(2)]));
    state.toggleSeat(1);
    expect(useExploreStore.getState().selectedIds).toEqual([1]);
    expect(useExploreStore.getState().previewSeatId).toBeNull();
    // Toggling again deselects without changing the camera
    useExploreStore.getState().toggleSeat(1);
    expect(useExploreStore.getState().selectedIds).toEqual([]);
    expect(useExploreStore.getState().previewSeatId).toBeNull();
  });

  it("refuses unavailable seats with a notice", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1, "sold"), seat(2, "reserved")]));
    useExploreStore.getState().toggleSeat(1);
    expect(useExploreStore.getState().selectedIds).toEqual([]);
    expect(useExploreStore.getState().notice).toMatch(/not available/i);
    useExploreStore.getState().toggleSeat(2);
    expect(useExploreStore.getState().selectedIds).toEqual([]);
  });

  it(`never selects more than ${MAX_SELECTED_SEATS} seats`, () => {
    const seats = Array.from({ length: 12 }, (_, index) => seat(index + 1));
    useExploreStore.getState().setInventory(inventory(1, seats));
    for (let id = 1; id <= 11; id += 1) useExploreStore.getState().toggleSeat(id);
    const state = useExploreStore.getState();
    expect(state.selectedIds).toHaveLength(MAX_SELECTED_SEATS);
    expect(state.selectedIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(state.notice).toMatch(/up to 10 seats/i);
  });

  it("keeps an inspected seat when another seat is removed", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2)]));
    useExploreStore.getState().toggleSeat(1);
    useExploreStore.getState().toggleSeat(2);
    useExploreStore.getState().previewSeat(2);
    expect(useExploreStore.getState().previewSeatId).toBe(2);
    useExploreStore.getState().removeSelected(1);
    expect(useExploreStore.getState().selectedIds).toEqual([2]);
    expect(useExploreStore.getState().previewSeatId).toBe(2);
    useExploreStore.getState().removeSelected(2);
    expect(useExploreStore.getState().previewSeatId).toBeNull();
  });

  it("previews without selecting when asked to view a seat", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2)]));
    useExploreStore.getState().previewSeat(2);
    expect(useExploreStore.getState().previewSeatId).toBe(2);
    expect(useExploreStore.getState().selectedIds).toEqual([]);
    useExploreStore.getState().previewSeat(null);
    expect(useExploreStore.getState().previewSeatId).toBeNull();
  });

  it("removes seats taken by other customers and exits their view", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2), seat(3)]));
    useExploreStore.getState().toggleSeat(1);
    useExploreStore.getState().toggleSeat(2);
    useExploreStore.getState().applyStatusChanges([
      { seat_id: 2, status: "reserved" },
      { seat_id: 3, status: "sold" },
    ]);
    const state = useExploreStore.getState();
    expect(state.selectedIds).toEqual([1]);
    expect(state.previewSeatId).toBeNull();
    expect(state.inventory?.seatsById.get(2)?.status).toBe("reserved");
    expect(state.inventory?.seats.find((item) => item.id === 3)?.status).toBe("sold");
    expect(state.notice).toMatch(/taken by someone else/i);
  });

  it("keeps only still-available selections when a refreshed inventory arrives", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2)]));
    useExploreStore.getState().toggleSeat(1);
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2, "sold")]));
    expect(useExploreStore.getState().selectedIds).toEqual([1]);
  });

  it(`compares up to ${MAX_COMPARE_SEATS} available seats and persists them`, () => {
    const seats = Array.from({ length: 6 }, (_, index) => seat(index + 1));
    seats.push(seat(99, "sold"));
    useExploreStore.getState().setInventory(inventory(1, seats));
    for (let id = 1; id <= 5; id += 1) useExploreStore.getState().toggleCompare("aurora", id);
    const state = useExploreStore.getState();
    expect(state.compare.seatIds).toEqual([1, 2, 3, 4]);
    expect(state.compare.eventSlug).toBe("aurora");
    expect(state.notice).toMatch(/up to 4 seats/i);
    // Sold seats cannot be compared
    useExploreStore.getState().toggleCompare("aurora", 99);
    expect(useExploreStore.getState().compare.seatIds).toEqual([1, 2, 3, 4]);
    // Persisted to localStorage
    expect(JSON.parse(localStorage.getItem("seatverse.compare.v1") ?? "{}").seatIds).toEqual([1, 2, 3, 4]);
    // Removing one writes through again
    useExploreStore.getState().removeCompare(2);
    expect(useExploreStore.getState().compare.seatIds).toEqual([1, 3, 4]);
    useExploreStore.getState().clearCompare();
    expect(useExploreStore.getState().compare.seatIds).toEqual([]);
    expect(localStorage.getItem("seatverse.compare.v1")).toBeNull();
  });

  it("drops the comparison when an inventory from another event loads", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1), seat(2)]));
    useExploreStore.getState().toggleCompare("aurora", 1);
    useExploreStore.getState().setInventory(inventory(2, [seat(1), seat(2)]));
    expect(useExploreStore.getState().compare.seatIds).toEqual([]);
  });

  it("clears the selection and preview on clearSelection", () => {
    useExploreStore.getState().setInventory(inventory(1, [seat(1)]));
    useExploreStore.getState().toggleSeat(1);
    useExploreStore.getState().clearSelection();
    expect(useExploreStore.getState().selectedIds).toEqual([]);
    expect(useExploreStore.getState().previewSeatId).toBeNull();
  });
});
