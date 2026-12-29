from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger("seatverse.realtime")
BROADCAST_TIMEOUT_SECONDS = 2.0


class ConnectionManager:
    """Per-event WebSocket rooms used to push seat state changes."""

    def __init__(self) -> None:
        self._rooms: dict[int, set[WebSocket]] = {}
        self._lock = asyncio.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, event_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._rooms.setdefault(event_id, set()).add(websocket)

    async def disconnect(self, event_id: int, websocket: WebSocket) -> None:
        async with self._lock:
            room = self._rooms.get(event_id)
            if room is not None:
                room.discard(websocket)
                if not room:
                    self._rooms.pop(event_id, None)

    def connection_count(self, event_id: int) -> int:
        return len(self._rooms.get(event_id, ()))

    def total_connections(self) -> int:
        return sum(len(room) for room in self._rooms.values())

    async def _send_one(self, websocket: WebSocket, payload: str, message: dict[str, Any]) -> bool:
        try:
            send_text = getattr(websocket, "send_text", None)
            if send_text is not None:
                await asyncio.wait_for(send_text(payload), timeout=BROADCAST_TIMEOUT_SECONDS)
            else:
                await asyncio.wait_for(websocket.send_json(message), timeout=BROADCAST_TIMEOUT_SECONDS)
            return True
        except Exception:
            return False

    async def broadcast(self, event_id: int, message: dict[str, Any]) -> None:
        room = list(self._rooms.get(event_id, ()))
        if not room:
            return
        payload = json.dumps(message, separators=(",", ":"))
        results = await asyncio.gather(*(self._send_one(ws, payload, message) for ws in room), return_exceptions=True)
        for websocket, ok in zip(room, results):
            if ok is not True:
                await self.disconnect(event_id, websocket)

    def notify(self, event_id: int, message: dict[str, Any]) -> None:
        """Thread-safe publish from sync endpoints or worker threads."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        try:
            asyncio.run_coroutine_threadsafe(self.broadcast(event_id, message), loop)
        except RuntimeError:  # pragma: no cover - loop shutting down
            logger.debug("realtime loop unavailable")


manager = ConnectionManager()


def seat_update_message(changes: list[tuple[int, str]]) -> dict[str, Any]:
    return {"type": "seat_update", "changes": [{"seat_id": seat_id, "status": status} for seat_id, status in changes]}
