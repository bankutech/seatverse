export interface HeldSeat {
  seatId: number;
  code: string;
  sectionName: string;
  rowLabel: string;
  number: number;
  priceCents: number;
}

export interface StoredHold {
  eventId: number;
  eventSlug: string;
  eventTitle: string;
  venueName: string;
  startsAt: string;
  expiresAt: string;
  currency: string;
  reservationIds: number[];
  seats: HeldSeat[];
  showTime?: string | null;
  showLanguage?: string | null;
  cinemaFormat?: string | null;
  releasePending?: boolean;
  sandboxRef?: string;
}

const KEY = "seatverse.hold.v1";
const CONFIRM_KEY = "seatverse.confirmation.v1";

export function confirmationKey(signature: string, userId: number, create: () => string): string {
  try {
    const raw = sessionStorage.getItem(CONFIRM_KEY);
    if (raw) {
      const previous = JSON.parse(raw) as { signature?: string; userId?: number; key?: string };
      if (previous.signature === signature && previous.userId === userId && typeof previous.key === "string" && previous.key.length > 0) return previous.key;
    }
    const key = create();
    sessionStorage.setItem(CONFIRM_KEY, JSON.stringify({ signature, userId, key }));
    return key;
  } catch {
    return create();
  }
}

export function saveHold(hold: StoredHold): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(hold));
  } catch {
    // ignore storage failures
  }
}

export function loadHold(): StoredHold | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredHold;
    if (!parsed.reservationIds?.length || !parsed.seats?.length || !parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearHold(): void {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(CONFIRM_KEY);
  } catch {
    // ignore
  }
}
