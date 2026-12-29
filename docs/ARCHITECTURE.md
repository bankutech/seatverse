# SeatVerse architecture

## Runtime shape

SeatVerse is a React 19 and TypeScript client served by Vite. The API is FastAPI with SQLAlchemy and PostgreSQL. The browser gets venue configuration and seat inventory from the API; it does not invent an independent inventory. The configuration schema and generated seat coordinates are owned by `backend/app/geometry/`.

```text
Browser pages and Zustand stores
          │ REST / WebSocket
          ▼
FastAPI routers ── services ── SQLAlchemy ── PostgreSQL
          │                         │
          └─ geometry engine        └─ event / seat / hold / booking data
```

The frontend routes are declared in `frontend/src/App.tsx`. Main customer flows cover event discovery, event detail, the 3D explorer, seat comparison, checkout, reservations, and booking history. Organizer flows cover venue and event configuration, event publishing, and the box office.

## Seat inventory and booking

The event inventory endpoint returns a compact column-oriented seat payload and an ETag based on the event inventory version. The client decodes it into typed seat records and stores selection and comparison state in Zustand. Current status values come from PostgreSQL and are also applied from event WebSocket messages.

Reservation creation, hold conversion, release, and expiry live in `backend/app/services/booking.py`. Hold creation uses a transaction, row locks, and the partial unique index for active reservations. A hold expires after the configured TTL; the app sweeper and lazy expiry paths return seats to sale. A demo payment adapter exists, and an unconfigured provider fails closed. No card details are stored.

## Venue geometry

`backend/app/geometry/schema.py` validates venue configuration version 1.0. `layout.py` generates seat coordinates, orientation, rows, levels, sections, and tier data. `sightlines.py` derives the stored viewing estimates from that layout. The same resolved venue config is sent to the renderer and consumed by the camera and architecture components.

The React Three Fiber scene is split between `VenueScene`, `Architecture`, `CinemaInteriors`, `SeatInstances`, `CameraRig`, screen and marker components. Seat batches group by model class and instance upholstery, shell, hardware, and cupholders. The overview selection and 2D seat index both resolve to the same backend seat ID. The comparison page renders live miniature scenes from each chosen seat.

## Local dependencies and limits

PostgreSQL is required for API and backend integration tests. The in-memory WebSocket room manager, rate limiter, and response cache are process-local. Run one API worker until these are moved to shared infrastructure. Blender is not part of the runtime and no GLB asset pipeline is currently wired in. See [3D engine](3D_ENGINE.md), [API](API.md), and [limitations](LIMITATIONS.md).
