from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Request, Response, WebSocket, WebSocketDisconnect, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, text

from .config import Settings, get_settings
from .database import SessionLocal
from .deps import require_admin
from .logging_config import configure_logging, request_id_ctx
from .metrics import metrics
from .models import Event, RevokedToken, User, utcnow
from .realtime import manager
from .routers import films, trials, auth, bookings, desk, events, payments, venues
from .services.booking import BookingError, expire_reservations
from .services.idempotency import purge_expired_idempotency

configure_logging()
logger = logging.getLogger("seatverse")
access_logger = logging.getLogger("seatverse.access")
_SAFE_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

SWEEP_INTERVAL_SECONDS = 5.0
MAINTENANCE_SWEEP_EVERY_TICKS = 60  # ~5 minutes


async def _sweeper() -> None:
    """Release expired seat holds, notify connected clients, and periodically prune expired auth/idempotency rows."""
    tick = 0
    while True:
        try:
            changes = await asyncio.to_thread(_expire_once)
            for event_id, seat_changes in changes.items():
                if seat_changes:
                    await manager.broadcast(
                        event_id,
                        {
                            "type": "seat_update",
                            "changes": [{"seat_id": seat_id, "status": seat} for seat_id, seat in seat_changes],
                        },
                    )
            tick += 1
            if tick >= MAINTENANCE_SWEEP_EVERY_TICKS:
                tick = 0
                await asyncio.to_thread(_maintenance_once)
        except asyncio.CancelledError:  # pragma: no cover - shutdown path
            raise
        except Exception:  # pragma: no cover - defensive logging
            logger.exception("reservation sweeper failed")
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)


def _expire_once() -> dict[int, list[tuple[int, str]]]:
    with SessionLocal() as session:
        return expire_reservations(session)


def _maintenance_once() -> None:
    with SessionLocal() as session:
        now = utcnow()
        purged_idem = purge_expired_idempotency(session)
        purged_tokens = int(
            session.execute(delete(RevokedToken).where(RevokedToken.expires_at <= now)).rowcount or 0
        )
        session.commit()
        if purged_idem or purged_tokens:
            logger.info("maintenance sweep removed %d idempotency and %d revoked token rows", purged_idem, purged_tokens)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.validate_for_runtime()
    manager.bind_loop(asyncio.get_running_loop())
    sweeper = asyncio.create_task(_sweeper())
    try:
        yield
    finally:
        sweeper.cancel()
        try:
            await sweeper
        except asyncio.CancelledError:
            pass


def _resolve_request_id(request: Request) -> str:
    incoming = request.headers.get("x-request-id", "").strip()
    if incoming and _SAFE_REQUEST_ID_RE.match(incoming):
        return incoming
    return uuid.uuid4().hex


def _apply_security_headers(response: Response, request: Request, settings: Settings, request_id: str) -> None:
    response.headers["X-Request-ID"] = request_id
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if request.url.path.startswith("/api"):
        response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    elif request.url.path.startswith("/assets/"):
        # Vite emits content-hashed file names, so these never change in place.
        response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")


class _SmartGZipMiddleware(GZipMiddleware):
    """GZipMiddleware that respects RFC 9110 q=0 and avoids duplicate Vary headers."""

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http":
            raw_encoding = ""
            for key, value in scope.get("headers", ()):
                if key == b"accept-encoding":
                    raw_encoding = value.decode("latin-1")
                    break
            if not events.accepts_gzip(raw_encoding):
                await self.app(scope, receive, send)
                return
        await super().__call__(scope, receive, send)


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(getattr(logging, settings.log_level.upper(), logging.INFO))
    app = FastAPI(
        title="SeatVerse 3D API",
        version="1.0.0",
        description=(
            "3D venue exploration, seat selection and inventory API. "
            "Sightline values are geometry simulations, not photographically validated views."
        ),
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "If-None-Match", "Idempotency-Key", "X-Requested-With"],
        expose_headers=["ETag", "Retry-After", "X-Request-ID"],
        max_age=600,
    )
    app.add_middleware(_SmartGZipMiddleware, minimum_size=1024)

    @app.middleware("http")
    async def security_and_size_guard(request: Request, call_next):
        request_id = _resolve_request_id(request)
        request.state.request_id = request_id
        token = request_id_ctx.set(request_id)
        started = time.perf_counter()
        status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        try:
            length = request.headers.get("content-length")
            if length is not None and length.isdigit() and int(length) > get_settings().max_body_bytes:
                response: Response = JSONResponse(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    content={"detail": {"code": "payload_too_large", "message": "Request body is too large."}},
                )
            else:
                response = await call_next(request)
            status_code = response.status_code
            _apply_security_headers(response, request, settings, request_id)
            return response
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
            metrics.record_request(status_code, duration_ms)
            log_fn = access_logger.error if status_code >= 500 else access_logger.info
            log_fn(
                "%s %s -> %s (%.2fms)",
                request.method,
                request.url.path,
                status_code,
                duration_ms,
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": status_code,
                    "duration_ms": duration_ms,
                    "headers": dict(request.headers),
                },
            )
            request_id_ctx.reset(token)

    @app.exception_handler(BookingError)
    async def _booking_error(_request: Request, exc: BookingError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail()})

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"loc": [str(part) for part in error.get("loc", ())], "msg": str(error.get("msg"))}
            for error in exc.errors()[:20]
        ]
        if errors:
            location = ".".join(errors[0]["loc"])
            message = f"{location}: {errors[0]['msg']}" if location else errors[0]["msg"]
        else:
            message = "Invalid request."
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": {"code": "validation_error", "message": message, "errors": errors}},
        )

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": {"code": "internal_error", "message": "Something went wrong on our side."}},
        )

    app.include_router(films.router, prefix="/api")
    app.include_router(trials.router, prefix="/api")
    app.include_router(auth.router, prefix="/api")
    app.include_router(venues.router, prefix="/api")
    app.include_router(events.router, prefix="/api")
    app.include_router(bookings.router, prefix="/api")
    app.include_router(payments.router, prefix="/api")
    app.include_router(desk.router, prefix="/api")

    @app.get("/api/health", tags=["meta"])
    def health() -> JSONResponse:
        try:
            with SessionLocal() as session:
                session.execute(text("SELECT 1"))
        except Exception:
            logger.warning("health check database probe failed", exc_info=True)
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"status": "degraded", "database": "unavailable"},
            )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "ok", "database": "ok"},
        )

    @app.get("/api/ready", tags=["meta"])
    def readiness() -> JSONResponse:
        current = get_settings()
        try:
            with SessionLocal() as session:
                session.execute(text("SELECT 1"))
                has_alembic = session.execute(
                    text("SELECT to_regclass('public.alembic_version')")
                ).scalar_one_or_none()
                alembic_ver = (
                    session.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).scalar_one_or_none()
                    if has_alembic is not None
                    else None
                )
        except Exception:
            logger.warning("readiness probe failed", exc_info=True)
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"ready": False, "database": "unavailable"},
            )
        if current.is_production and (alembic_ver is None or current.payment_provider == "demo"):
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "ready": False,
                    "database": "ok",
                    "schema_revision": alembic_ver,
                    "payment_provider": current.payment_provider,
                },
            )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                "ready": True,
                "database": "ok",
                "schema_revision": alembic_ver,
                "payment_provider": current.payment_provider,
            },
        )

    @app.get("/api/metrics", tags=["meta"])
    def get_metrics(_admin: User = Depends(require_admin)) -> dict[str, Any]:
        return metrics.snapshot(websocket_connections=manager.total_connections())

    @app.websocket("/api/ws/events/{event_id}")
    async def event_socket(websocket: WebSocket, event_id: int) -> None:
        with SessionLocal() as session:
            event = session.get(Event, event_id)
            version = event.inventory_version if event is not None else None
            on_sale = bool(event is not None and event.status == "published")
        if event is None:
            await websocket.close(code=4404)
            return
        await manager.connect(event_id, websocket)
        try:
            await websocket.send_json(
                {"type": "hello", "event_id": event_id, "inventory_version": version, "on_sale": on_sale}
            )
            while True:
                message = await websocket.receive_text()
                if message == "ping":
                    await websocket.send_json({"type": "pong"})
        except WebSocketDisconnect:
            pass
        except Exception:  # pragma: no cover - broken socket
            pass
        finally:
            await manager.disconnect(event_id, websocket)

    # Optional single-origin deployment: serve the built SPA when STATIC_DIR is set.
    if settings.static_dir:
        static_path = Path(settings.static_dir).resolve()
        index_file = static_path / "index.html"
        if index_file.is_file():
            assets_dir = static_path / "assets"
            if assets_dir.is_dir():
                app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

            @app.get("/{full_path:path}", include_in_schema=False)
            def spa_fallback(full_path: str):
                if full_path.startswith("api/"):
                    return JSONResponse(status_code=404, content={"detail": {"code": "not_found", "message": "Not found."}})
                candidate = (static_path / full_path).resolve()
                if full_path and candidate.is_file() and static_path in candidate.parents:
                    media_type = "model/gltf-binary" if candidate.suffix.lower() == ".glb" else None
                    return FileResponse(candidate, media_type=media_type, headers={"Cache-Control": "public, max-age=3600"})
                if full_path.split("/", 1)[0] in {"assets", "models"} or Path(full_path).suffix.lower() in {".glb", ".gltf", ".js", ".css", ".png", ".jpg", ".jpeg", ".webp", ".woff2", ".svg"}:
                    return JSONResponse(status_code=404, content={"detail": {"code": "asset_not_found", "message": "Asset not found."}})
                # The SPA shell must revalidate so a new deploy is picked up at once.
                return FileResponse(index_file, headers={"Cache-Control": "no-cache"})
        else:
            logger.warning("STATIC_DIR is set but %s does not exist", index_file)

    return app


app = create_app()
