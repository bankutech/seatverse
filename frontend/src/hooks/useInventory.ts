import { useEffect, useRef } from "react";

import { ApiError, eventSocketUrl, fetchInventory, type SeatStatusChange } from "../lib/api";
import { useAuthStore } from "../store/auth";
import { useExploreStore } from "../store/explore";

const etagCache = new Map<number, string>();

/**
 * Loads an event's seat inventory into the explore store and keeps it live:
 *  - conditional GET (ETag) so unchanged inventories are cheap
 *  - WebSocket room for seat holds / sales pushed by other customers
 *  - automatic reconnect with capped backoff
 */
export function useEventInventory(eventId: number | null, options: { live?: boolean } = {}) {
  const live = options.live !== false;
  const token = useAuthStore((state) => state.token);
  const beginLoad = useExploreStore((state) => state.beginLoad);
  const setInventory = useExploreStore((state) => state.setInventory);
  const failLoad = useExploreStore((state) => state.failLoad);
  const applyStatusChanges = useExploreStore((state) => state.applyStatusChanges);
  const reloadRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (eventId === null) return undefined;
    let cancelled = false;
    let socket: WebSocket | null = null;
    let retry = 0;
    let retryTimer: number | undefined;
    let closed = false;
    const controller = new AbortController();

    const current = useExploreStore.getState();
    if (current.eventId !== eventId || current.status === "idle" || current.status === "error") {
      beginLoad(eventId);
    }

    const load = async (force: boolean) => {
      const state = useExploreStore.getState();
      const hasInventory = state.inventory?.eventId === eventId && state.status === "ready";
      const etag = !force && hasInventory ? etagCache.get(eventId) : undefined;
      try {
        const result = await fetchInventory(eventId, { token, etag, signal: controller.signal });
        if (cancelled) return;
        if (result.notModified) return;
        if (result.inventory) {
          if (result.etag) etagCache.set(eventId, result.etag);
          setInventory(result.inventory);
        }
      } catch (error) {
        if (cancelled || (error as Error).name === "AbortError") return;
        failLoad(error instanceof ApiError ? error.message : "Could not load the seat inventory.");
      }
    };

    reloadRef.current = () => {
      void load(true);
    };
    void load(false);

    const connect = () => {
      if (closed || !live) return;
      try {
        socket = new WebSocket(eventSocketUrl(eventId));
      } catch {
        return;
      }
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as {
            type?: string;
            inventory_version?: number;
            changes?: SeatStatusChange[];
          };
          const state = useExploreStore.getState();
          if (message.type === "hello") {
            if (state.inventory?.eventId === eventId && message.inventory_version !== state.inventory.version) {
              void load(true);
            }
            retry = 0;
          } else if (message.type === "seat_update" && Array.isArray(message.changes)) {
            if (state.inventory?.eventId === eventId) applyStatusChanges(message.changes);
          } else if (message.type === "inventory_reset") {
            if (state.inventory?.eventId === eventId) void load(true);
          }
        } catch {
          // Ignore malformed frames.
        }
      };
      socket.onclose = () => {
        if (closed) return;
        retry += 1;
        retryTimer = window.setTimeout(connect, Math.min(10000, 900 * retry));
      };
      socket.onerror = () => {
        socket?.close();
      };
    };
    if (live) connect();

    return () => {
      cancelled = true;
      closed = true;
      controller.abort();
      if (retryTimer) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [eventId, token, live, beginLoad, setInventory, failLoad, applyStatusChanges]);

  return { reload: () => reloadRef.current() };
}
