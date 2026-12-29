import { create } from "zustand";

import { ApiError, api } from "../lib/api";
import type { AuthResponse, User } from "../lib/types";

const STORAGE_KEY = "seatverse.auth.v1";

interface AuthState {
  /** In-memory bearer token for the active tab only; never persisted to web storage. */
  token: string | null;
  user: User | null;
  expiresAt: string | null;
  hydrated: boolean;
  setAuth: (auth: AuthResponse) => void;
  hydrate: () => Promise<User | null>;
  clearSession: () => void;
  logout: () => Promise<void>;
}

let authEpoch = 0;
let hydrateSeq = 0;
let inflightHydrate: Promise<User | null> | null = null;

function persistAuthMeta(user: User, expiresAt: string | null): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ user, expiresAt }));
  } catch {
    // Storage can be unavailable in private windows; the cookie session still works.
  }
}

function clearStoredAuth(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

function loadStoredAuth(): Pick<AuthState, "token" | "user" | "expiresAt" | "hydrated"> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { token: null, user: null, expiresAt: null, hydrated: false };
    const parsed = JSON.parse(raw) as { token?: unknown; user?: User; expiresAt?: string | null };
    if (!parsed.user || typeof parsed.user.id !== "number") {
      clearStoredAuth();
      return { token: null, user: null, expiresAt: null, hydrated: false };
    }
    if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
      clearStoredAuth();
      return { token: null, user: null, expiresAt: null, hydrated: false };
    }
    const expiresAt = parsed.expiresAt ?? null;
    // Strip any legacy JWT previously stored in localStorage.
    if ("token" in parsed) {
      persistAuthMeta(parsed.user, expiresAt);
    }
    return { token: null, user: parsed.user, expiresAt, hydrated: false };
  } catch {
    return { token: null, user: null, expiresAt: null, hydrated: false };
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...loadStoredAuth(),
  setAuth: (auth) => {
    authEpoch += 1;
    inflightHydrate = null;
    persistAuthMeta(auth.user, auth.expires_at);
    set({
      token: auth.access_token,
      user: auth.user,
      expiresAt: auth.expires_at,
      hydrated: true,
    });
  },
  clearSession: () => {
    authEpoch += 1;
    inflightHydrate = null;
    clearStoredAuth();
    set({ token: null, user: null, expiresAt: null, hydrated: true });
  },
  hydrate: () => {
    if (inflightHydrate) return inflightHydrate;
    const epoch = authEpoch;
    const seq = ++hydrateSeq;
    inflightHydrate = (async () => {
      try {
        const me = await api.me(get().token);
        if (epoch !== authEpoch) return get().user;
        if (!me) {
          clearStoredAuth();
          set({ token:null, user:null, expiresAt:null, hydrated:true });
          return null;
        }
        const expiresAt = get().expiresAt;
        persistAuthMeta(me, expiresAt);
        set({ user: me, hydrated: true });
        return me;
      } catch (caught) {
        if (epoch !== authEpoch) return get().user;
        if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) {
          clearStoredAuth();
          set({ token: null, user: null, expiresAt: null, hydrated: true });
          return null;
        }
        set({ hydrated: true });
        return get().user;
      } finally {
        if (hydrateSeq === seq) {
          inflightHydrate = null;
        }
      }
    })();
    return inflightHydrate;
  },
  logout: async () => {
    authEpoch += 1;
    inflightHydrate = null;
    const currentToken = get().token;
    try {
      await api.logout(currentToken);
    } catch {
      // Clear local session state even if logout request fails or token already expired.
    } finally {
      clearStoredAuth();
      set({ token: null, user: null, expiresAt: null, hydrated: true });
    }
  },
}));
