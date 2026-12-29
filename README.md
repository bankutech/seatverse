# SeatVerse 3D

**See the view before you buy the seat.**

SeatVerse 3D is a full-stack 3D venue exploration and multi-seat booking platform built with **React 19**, **TypeScript**, **Three.js / React Three Fiber**, **Zustand**, **FastAPI**, **SQLAlchemy 2**, and **PostgreSQL 16**. It reconstructs venues from a single JSON schema (`schema_version: "1.0"`), lets users orbit the room or sit at any seat's eye point (`1.15 m` above floor elevation), compare up to 4 seats side by side, hold up to 10 seats transactionally for 8 minutes, and confirm bookings with HMAC-SHA256 signed door QR tokens.

---

## Key Features

### 3D Venue Explorer & Cinema Simulator
- **On-demand WebGL rendering (`frameloop="demand"`)** for low idle GPU usage on integrated graphics and ARM64 laptops.
- **Instanced seating** across seven seat model classes (`standard`, `premium`, `recliner`, `vip`, `theatre`, `concert`, `accessible`) with four instanced material layers (upholstery, shell, hardware, cupholders) and automatic lower-detail geometry for large venues (`>= 1,000` seats).
- **Accessible wheelchair bays**: step-free Front Row 1 positions in **Lumen Cinema** (`L-1-1`, `C-1-1`, `C-1-2`, `C-1-9`, `C-1-10`, `R-1-6`) rendered as open floor bays with wheel curbs and side transfer rail.
- **Cinema architecture & safety details** (`CinemaInteriors.tsx`): front screen apron, enclosed rear acoustic wall, elevated rear crossover deck behind the top row, continuous steel aisle handrails, front `1:12` ADA ramps, dual rear exits, and rear projection booth window.
- **Technical view**: turns the front projection screen translucent (`opacity: 0.34`) so behind-screen Front L/C/R speakers remain visible, renders omnidirectional subwoofer floor rings, and displays a 4-corner pyramidal projector throw frustum.
- **Multi-format cinema support**: `standard`, `imax`, `dolby`, `screenx`, `plf`, `recliner`, `4dx`, and `boutique` (`frontend/src/venue-engine/cinemaFormats.ts`).
- **First-person seat view**: camera lerps to `(seat.x, seat.y + 1.15, seat.z)` facing the stage, screen, or field. While seated, drag/touch looks around, wheel/pinch adjusts FOV (`20–74°`), arrow keys pan/tilt, and `Escape` returns to overview.
- **Honest geometry preview**: every sightline readout is clearly labeled as a geometry-based simulation rather than photography or acoustic certification.

### Multi-Seat Selection, Comparison & Booking
- **Independent multi-seat selection (BookMyShow-style)**: click multiple available seats to add them to the booking tray (up to **10 seats** per reservation); clicking a selected seat deselects only that seat.
- **Persistent selection**: selected seat IDs persist in `sessionStorage` per event and are filtered against live server availability on refresh.
- **Optional side-by-side comparison**: compare up to **4 seats** independently on `/compare` with distance, elevation, off-axis angle, sightline rating, and live 3D seat-eye previews without reserving inventory.
- **Transactional holds & concurrency**: `POST /api/events/{id}/reservations` locks seats inside a single database transaction with `SELECT ... FOR UPDATE`, enforces a partial unique index `uq_active_reservation_seat`, and automatically expires holds after 8 minutes.
- **Showtime & format previews**: configured language/time and screen-format options are explicitly illustrative. The authoritative reservation and receipt use the published event's date/time and inventory; switching a preview does not create a separate screening.
- **Signed door QR tickets**: confirmed bookings generate an HMAC-SHA256 signed token (`SV1.<reference>.<event_id>.<sig16>`) verified by the box-office check-in desk (`POST /api/bookings/{reference}/check-in`).

### Seeded Venues & Events
- **Aurora Arena** (`arena`) — 8,340 seats
- **Meridian Stadium** (`stadium`) — 24,160 seats
- **Lumen Cinema** (`cinema`) — 284 seats (enlarged `24 × 30 × 14 m` hall, `16.0 × 7.4 m` screen, Front Row 1 wheelchair bays)
- **Odeon Theatre** (`theatre`) — 1,002 seats
- **Helios Auditorium** (`auditorium`) — 372 seats

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript (strict), Vite 8 (Rolldown), Zustand 5, React Router |
| 3D Engine | Three.js 0.188, `@react-three/fiber` 9, `@react-three/drei` 10 |
| Styling | Custom CSS design tokens (`tokens.css`, `base.css`, `app.css`, `redesign.css`), `@fontsource` fonts |
| Backend | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, `pg8000` (pure-Python PostgreSQL driver) |
| Database | PostgreSQL 16 (local, no Docker required) |
| Auth & Security | `scrypt` password hashing, HS256 JWT (`PyJWT`), HMAC-SHA256 ticket tokens, rate limiting, security headers, audit logs |
| Testing | `pytest`, `vitest`, Testing Library, ESLint, Playwright E2E |

---

## Quick Start (Windows / No Docker)

Prerequisites: **Node.js 20+**, **Python 3.13**, **`uv`**, and local **PostgreSQL 14+** (default port `5433`).

### 1. Start PostgreSQL
```powershell
# Using the repository script (adjust SEATVERSE_PG_BIN if PostgreSQL is installed elsewhere)
powershell -ExecutionPolicy Bypass -File scripts/pg.ps1 start
powershell -ExecutionPolicy Bypass -File scripts/pg.ps1 status
```

On macOS/Linux/Git Bash:
```bash
bash scripts/pg.sh start
```

### 2. Backend Setup & Run
```powershell
cd backend
uv venv .venv --python 3.13
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }  # preserve existing settings
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 3. Frontend Setup & Run
```powershell
cd frontend
npm install
npm run dev   # http://127.0.0.1:5173 (proxies /api and /api/ws to :8000)
```

### Demo Accounts (local development only)
- Attendee: `demo@seatverse.dev` / `demo1234`
- Organizer: `organizer@seatverse.dev` / `organizer1234`
- Admin: `admin@seatverse.dev` / `admin1234`

---

## Project Structure

```text
Seat Verse/
├─ backend/
│  ├─ app/
│  │  ├─ main.py              FastAPI app, middleware, WebSockets, expiry sweeper, optional SPA static serving
│  │  ├─ config.py            Environment settings (pydantic-settings)
│  │  ├─ models.py            SQLAlchemy ORM models
│  │  ├─ schemas.py           Strict Pydantic API contracts
│  │  ├─ security.py          scrypt hashing, JWT encode/decode, HMAC-SHA256 SV1 ticket signing
│  │  ├─ geometry/            Venue schema v1.0, layout generator, sightline ray-box engine
│  │  ├─ services/            Inventory, transactional booking, catalog, idempotency, audit
│  │  ├─ routers/             auth, venues, events, bookings, desk (cancel, check-in, admin users)
│  │  ├─ seed_presets.py      5 venue configurations, events, and demo users
│  │  └─ seed.py              Database seed CLI
│  ├─ migrations/             Alembic schema migrations
│  └─ tests/                  pytest test suite
├─ frontend/
│  ├─ e2e/                    Playwright end-to-end specs
│  ├─ vite.config.ts          Rolldown code splitting (every JS chunk < 500 kB)
│  └─ src/
│     ├─ pages/               Landing, Events, EventDetail, Explore, Compare, Checkout, Bookings, Desk, Manage, Builders
│     ├─ components/          CinemaDock, ExplorePanels, TicketCode, SiteHeader, VenueLoader, StateViews
│     ├─ three/               VenueCanvas, VenueScene, Architecture, CinemaInteriors, Screen, SeatInstances, CameraRig, Markers
│     ├─ venue-engine/        camera.ts, cinemaFormats.ts, sightlines.ts, terrace.ts
│     ├─ store/               auth.ts, explore.ts (Zustand + sessionStorage seat persistence)
│     └─ styles/              tokens.css, base.css, app.css, redesign.css
├─ docs/                      Architecture, API, DB, geometry, 3D engine, deployment, design, limitations
└─ scripts/                   Local PostgreSQL helpers (pg.ps1, pg.sh)
```

---

## Verification & Performance

See [the current release verification report](PRODUCTION_READINESS.md) for actual test results, reproducible checks, and remaining production prerequisites. Do not run `app.seed --reset` against an existing database containing data you need.

Latest verified checks in this workspace:

| Check | Command | Result |
| --- | --- | --- |
| Backend migrations + tests | `alembic upgrade head && pytest -q` | **123 passed**, 0 failed (isolated PostgreSQL, Alembic head `f1a2b3c4d5e6`) |
| Blender GLB asset validation | `node source/validate.cjs` | **62 GLBs**, **0 errors, 0 warnings** |
| Frontend lint | `npm run lint` | **0 errors, 0 warnings** |
| Frontend typecheck + production build | `npm run build` | **Exit 0**, built in `460ms`, **0 chunk warnings** |
| Frontend unit tests | `npm test -- --maxWorkers 2` | **11 test files, 74 passed**, 0 failed |
| Isolated built-app E2E | `live-runtime-fix.spec.ts` / `release-cinema.spec.ts` | **PASS**, 0 console errors |

### Bundle Optimization (`< 500 kB` per JS chunk)
Vite (`rolldownOptions.codeSplitting.groups`) splits heavy 3D libraries cleanly so every emitted JS chunk stays under `500 kB`:
- `three` — `423.60 kB` (`104.94 kB` gzip)
- `three-core` — `386.08 kB` (`102.24 kB` gzip)
- `react` — `256.68 kB` (`81.61 kB` gzip)
- `r3f` — `164.59 kB` (`51.97 kB` gzip)
- `VenueCanvas` — `70.31 kB` (`23.47 kB` gzip)
- `index.css` — `96.92 kB` (`19.25 kB` gzip)
- `three-stdlib` — `15.24 kB` (`4.58 kB` gzip)
- `drei` — `15.17 kB` (`5.77 kB` gzip)

---

## Security & Data Integrity

- **Passwords**: `scrypt` with random 16-byte per-password salts.
- **Sessions & tokens**: HS256 JWT (`exp`, `iat`, `sub`, `jti`) and `SV1.` HMAC-SHA256 signed door QR tokens; tampered tokens are rejected at check-in.
- **Concurrency**: PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) plus partial unique index on active seat reservations prevent double-booking races.
- **Request hygiene**: Pydantic `extra="forbid"`, rate limiting, CORS allow-list, 1 MB body guard, security headers, and audit logging.
- **Payments**: fails closed unless explicitly set to `demo` (no raw card fields exist in UI or API).

---

## Known Limitations

- Sightline previews and quality scores are **geometry-based simulations**, not photographs, laser surveys, or certified acoustic measurements.
- Accessibility layouts in 3D represent design geometry only and do **not** certify legal ADA/local building-code compliance.
- Payment processing uses a **demo gateway** only — real PSP integration (Stripe/Razorpay) is intentionally not enabled.
- Rate limiting, inventory response cache, and WebSocket room broadcasting are **in-process** (use a single uvicorn worker per instance, or back them with a shared store before horizontal scaling).
- Real-GPU frame timing and multi-browser mobile device matrices are not automated in this repo.

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API.md](docs/API.md)
- [docs/DATABASE.md](docs/DATABASE.md)
- [docs/VENUE_SPEC.md](docs/VENUE_SPEC.md)
- [docs/GEOMETRY_ENGINE.md](docs/GEOMETRY_ENGINE.md)
- [docs/3D_ENGINE.md](docs/3D_ENGINE.md)
- [docs/TESTING.md](docs/TESTING.md)
- [docs/SETUP.md](docs/SETUP.md)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [docs/DESIGN.md](docs/DESIGN.md)
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md)
