import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api, createIdempotencyKey } from "../lib/api";
import type { AuthResponse, User } from "../lib/types";
import { useAuthStore } from "./auth";

const DEMO_USER: User = {
  id: 7,
  email: "demo@seatverse.dev",
  display_name: "Demo Attendee",
  role: "attendee",
  created_at: "2026-01-01T00:00:00Z",
};

const DEMO_AUTH: AuthResponse = {
  access_token: "secret-jwt-should-never-persist",
  token_type: "bearer",
  expires_at: "2099-01-01T00:00:00Z",
  user: DEMO_USER,
};

describe("auth store & api security", () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("never stores JWT access tokens in localStorage when setAuth runs", () => {
    useAuthStore.getState().setAuth(DEMO_AUTH);
    const state = useAuthStore.getState();
    expect(state.token).toBe("secret-jwt-should-never-persist");
    expect(state.user).toEqual(DEMO_USER);
    expect(state.hydrated).toBe(true);

    const raw = localStorage.getItem("seatverse.auth.v1");
    expect(raw).not.toBeNull();
    expect(raw).not.toContain("secret-jwt-should-never-persist");
    const parsed = JSON.parse(raw as string) as Record<string, unknown>;
    expect(parsed.token).toBeUndefined();
    expect(parsed.user).toEqual(DEMO_USER);
    expect(parsed.expiresAt).toBe(DEMO_AUTH.expires_at);
  });

  it("hydrates cookie session via GET /api/auth/session and clears stale sessions on 401", async () => {
    const meSpy = vi.spyOn(api, "me").mockResolvedValueOnce(DEMO_USER);
    const hydratedUser = await useAuthStore.getState().hydrate();
    expect(meSpy).toHaveBeenCalledTimes(1);
    expect(hydratedUser).toEqual(DEMO_USER);
    expect(useAuthStore.getState().user).toEqual(DEMO_USER);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().hydrated).toBe(true);

    vi.spyOn(api, "me").mockRejectedValueOnce(new ApiError(401, "unauthorized", "Session expired."));
    const clearedUser = await useAuthStore.getState().hydrate();
    expect(clearedUser).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(localStorage.getItem("seatverse.auth.v1")).toBeNull();
  });

  it("calls POST /api/auth/logout and clears in-memory and stored auth state", async () => {
    useAuthStore.getState().setAuth(DEMO_AUTH);
    const logoutSpy = vi.spyOn(api, "logout").mockResolvedValueOnce(undefined);

    await useAuthStore.getState().logout();
    expect(logoutSpy).toHaveBeenCalledWith("secret-jwt-should-never-persist");
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(localStorage.getItem("seatverse.auth.v1")).toBeNull();
  });

  it("sends credentials: include, X-Requested-With, and Idempotency-Key headers on API requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 1, reference: "SV-12345678" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const idemKey = createIdempotencyKey();
    expect(idemKey.length).toBeGreaterThan(8);
    await api.confirmBooking([11, 12], null, idemKey);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/bookings");
    expect(init.credentials).toBe("include");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Requested-With"]).toBe("SeatVerse");
    expect(headers["Idempotency-Key"]).toBe(idemKey);
    expect(headers.Authorization).toBeUndefined();
  });
});
