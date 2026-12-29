import { create } from "zustand";

import type { Inventory, Seat, SeatStatus } from "../lib/types";

export const MAX_SELECTED_SEATS = 10;
export const MAX_COMPARE_SEATS = 4;

const COMPARE_KEY = "seatverse.compare.v1";
const SELECTION_KEY_PREFIX = "seatverse.selection.v1.";

function loadSelection(eventId: number): number[] {
  try {
    const raw = sessionStorage.getItem(`${SELECTION_KEY_PREFIX}${eventId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is number => typeof id === "number").slice(0, MAX_SELECTED_SEATS);
  } catch {
    return [];
  }
}

function persistSelection(eventId: number | null, selectedIds: number[]): void {
  if (eventId === null) return;
  try {
    if (selectedIds.length === 0) sessionStorage.removeItem(`${SELECTION_KEY_PREFIX}${eventId}`);
    else sessionStorage.setItem(`${SELECTION_KEY_PREFIX}${eventId}`, JSON.stringify(selectedIds));
  } catch {
    // ignore storage failures
  }
}

export interface CompareState {
  eventId: number | null;
  eventSlug: string | null;
  seatIds: number[];
}

function loadCompare(): CompareState {
  try {
    const raw = localStorage.getItem(COMPARE_KEY);
    if (!raw) return { eventId: null, eventSlug: null, seatIds: [] };
    const parsed = JSON.parse(raw) as CompareState;
    if (!Array.isArray(parsed.seatIds) || parsed.seatIds.length === 0) {
      return { eventId: null, eventSlug: null, seatIds: [] };
    }
    return {
      eventId: typeof parsed.eventId === "number" ? parsed.eventId : null,
      eventSlug: typeof parsed.eventSlug === "string" ? parsed.eventSlug : null,
      seatIds: parsed.seatIds.filter((id) => typeof id === "number").slice(0, MAX_COMPARE_SEATS),
    };
  } catch {
    return { eventId: null, eventSlug: null, seatIds: [] };
  }
}

function persistCompare(compare: CompareState): void {
  try {
    if (compare.seatIds.length === 0) localStorage.removeItem(COMPARE_KEY);
    else localStorage.setItem(COMPARE_KEY, JSON.stringify(compare));
  } catch {
    // ignore storage failures
  }
}

interface ExploreState {
  eventId: number | null;
  inventory: Inventory | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  selectedIds: number[];
  hoveredId: number | null;
  /** Seat whose perspective the camera is showing. null = full venue overview. */
  previewSeatId: number | null;
  compare: CompareState;
  notice: string | null;

  beginLoad: (eventId: number) => void;
  setInventory: (inventory: Inventory) => void;
  failLoad: (message: string) => void;
  applyStatusChanges: (changes: { seat_id: number; status: SeatStatus }[]) => void;
  toggleSeat: (seatId: number) => void;
  removeSelected: (seatId: number) => void;
  clearSelection: () => void;
  setHovered: (seatId: number | null) => void;
  previewSeat: (seatId: number | null) => void;
  toggleCompare: (eventSlug: string, seatId: number) => void;
  removeCompare: (seatId: number) => void;
  clearCompare: () => void;
  setNotice: (message: string | null) => void;
}

function withStatus(inventory: Inventory, changes: { seat_id: number; status: SeatStatus }[]): Inventory {
  let changed = false;
  const seatsById = new Map(inventory.seatsById);
  for (const change of changes) {
    const seat = seatsById.get(change.seat_id);
    if (!seat || seat.status === change.status) continue;
    seatsById.set(change.seat_id, { ...seat, status: change.status });
    changed = true;
  }
  if (!changed) return inventory;
  const seats: Seat[] = inventory.seats.map((seat) => seatsById.get(seat.id) ?? seat);
  return { ...inventory, seatsById, seats };
}

export const useExploreStore = create<ExploreState>((set, get) => ({
  eventId: null,
  inventory: null,
  status: "idle",
  error: null,
  selectedIds: [],
  hoveredId: null,
  previewSeatId: null,
  compare: loadCompare(),
  notice: null,

  beginLoad: (eventId) => {
    if (get().eventId === eventId && get().status === "ready") return;
    set({
      eventId,
      status: "loading",
      error: null,
      inventory: null,
      selectedIds: [],
      hoveredId: null,
      previewSeatId: null,
      notice: null,
    });
  },
  setInventory: (inventory) => {
    const state = get();
    const candidateIds = state.selectedIds.length > 0 ? state.selectedIds : loadSelection(inventory.eventId);
    // Keep only selections that are still available after a refresh.
    const selectedIds = candidateIds.filter((id) => inventory.seatsById.get(id)?.status === "available");
    persistSelection(inventory.eventId, selectedIds);
    const previewSeatId =
      state.previewSeatId !== null && inventory.seatsById.has(state.previewSeatId) ? state.previewSeatId : null;
    const compare = state.compare.eventId === inventory.eventId ? state.compare : { eventId: null, eventSlug: null, seatIds: [] };
    set({ eventId: inventory.eventId, inventory, status: "ready", error: null, selectedIds, previewSeatId, compare });
  },
  failLoad: (message) => set({ status: "error", error: message }),
  applyStatusChanges: (changes) => {
    const state = get();
    if (!state.inventory) return;
    const inventory = withStatus(state.inventory, changes);
    if (inventory === state.inventory) return;
    const lost = state.selectedIds.filter((id) => inventory.seatsById.get(id)?.status !== "available");
    const previewSeatId =
      state.previewSeatId !== null && inventory.seatsById.get(state.previewSeatId)?.status === "available"
        ? state.previewSeatId
        : null;
    set({
      inventory,
      selectedIds: state.selectedIds.filter((id) => !lost.includes(id)),
      previewSeatId,
      notice: lost.length > 0 ? "A seat in your selection was taken by someone else and was removed." : state.notice,
    });
  },
  toggleSeat: (seatId) => {
    const state = get();
    const seat = state.inventory?.seatsById.get(seatId);
    if (!seat) return;
    if (state.selectedIds.includes(seatId)) {
      const selectedIds = state.selectedIds.filter((id) => id !== seatId);
      persistSelection(state.eventId, selectedIds);
      set({
        selectedIds,
        previewSeatId: state.previewSeatId === seatId ? null : state.previewSeatId,
        notice: null,
      });
      return;
    }
    if (seat.status !== "available") {
      set({ notice: "That seat is not available." });
      return;
    }
    if (state.selectedIds.length >= MAX_SELECTED_SEATS) {
      set({ notice: `You can select up to ${MAX_SELECTED_SEATS} seats in one booking.` });
      return;
    }
    // Selection never starts a camera flight. Only an explicit inspection does.
    const nextIds = [...state.selectedIds, seatId];
    persistSelection(state.eventId, nextIds);
    set({ selectedIds: nextIds, hoveredId: null, notice: null });
  },
  removeSelected: (seatId) => {
    const state = get();
    const nextIds = state.selectedIds.filter((id) => id !== seatId);
    persistSelection(state.eventId, nextIds);
    set({
      selectedIds: nextIds,
      previewSeatId: state.previewSeatId === seatId ? null : state.previewSeatId,
    });
  },
  clearSelection: () => {
    persistSelection(get().eventId, []);
    set({ selectedIds: [], previewSeatId: null, notice: null });
  },
  setHovered: (seatId) => {
    if (get().hoveredId !== seatId) set({ hoveredId: seatId });
  },
  previewSeat: (seatId) => {
    if (seatId === null) {
      set({ previewSeatId: null });
      return;
    }
    const seat = get().inventory?.seatsById.get(seatId);
    if (!seat) return;
    set({ previewSeatId: seatId, hoveredId: null });
  },
  toggleCompare: (eventSlug, seatId) => {
    const state = get();
    const base: CompareState =
      state.compare.eventId === state.eventId
        ? state.compare
        : { eventId: state.eventId, eventSlug, seatIds: [] };
    let seatIds: number[];
    if (base.seatIds.includes(seatId)) {
      seatIds = base.seatIds.filter((id) => id !== seatId);
    } else {
      if (base.seatIds.length >= MAX_COMPARE_SEATS) {
        set({ notice: `You can compare up to ${MAX_COMPARE_SEATS} seats at once.` });
        return;
      }
      const seat = state.inventory?.seatsById.get(seatId);
      if (!seat || seat.status !== "available") {
        set({ notice: "Only available seats can be added to the comparison." });
        return;
      }
      seatIds = [...base.seatIds, seatId];
    }
    const compare: CompareState = { eventId: state.eventId, eventSlug, seatIds };
    persistCompare(compare);
    set({ compare, notice: null });
  },
  removeCompare: (seatId) => {
    const state = get();
    const compare = { ...state.compare, seatIds: state.compare.seatIds.filter((id) => id !== seatId) };
    persistCompare(compare);
    set({ compare });
  },
  clearCompare: () => {
    const compare: CompareState = { eventId: null, eventSlug: null, seatIds: [] };
    persistCompare(compare);
    set({ compare });
  },
  setNotice: (message) => set({ notice: message }),
}));
