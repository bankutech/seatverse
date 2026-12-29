# SeatVerse 3D

**See the exact view from your seat before you book it.**

SeatVerse 3D is a full-stack 3D venue exploration and multi-seat ticket booking platform. Instead of choosing seats from flat 2D dots, users orbit realistic cinema halls, theatres, concert arenas, auditoriums, and stadiums built from a single JSON venue specification, glide down to any chair at eye height (`1.15 m`), inspect geometry-calculated viewing angles and distance, compare up to 4 seats side by side, hold up to 10 seats transactionally, and confirm demo bookings with HMAC-SHA256 signed QR tickets.

> **Simulation note:** Sightline previews and scores are geometry-based simulations calculated from the venue model — not photographs, laser surveys, or certified acoustic/ADA measurements. Payments run in `demo` mode only (no real money or card data).

---

## Tech Stack

![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=09090b)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.188-000000?style=flat-square&logo=three.js&logoColor=white)
![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5-443E38?style=flat-square)
![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white)
![SQLAlchemy 2](https://img.shields.io/badge/SQLAlchemy-2.0-D71F00?style=flat-square&logo=sqlalchemy&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Blender](https://img.shields.io/badge/Blender-GLB%20Assets-F5792A?style=flat-square&logo=blender&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?style=flat-square&logo=playwright&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-74%20Passed-6E9F18?style=flat-square&logo=vitest&logoColor=white)

---

## Key Features

- **First-Person 3D Seat Previews:** Smooth elevated-arc camera dolly from wide auditorium overview directly to any seat's eye point (`1.15 m` above floor elevation), with free-look, zoom, keyboard navigation, and accessible 2D fallback.
- **Multi-Venue & Multi-Format 3D Engine:** Supports cinema, theatre, concert arena, stadium, and auditorium layouts across **5 venues / 34,158 configured seats**, **62 validated Blender GLB assets**, and 6 distinct cinema formats (`standard`, `imax`, `dolby`, `4dx`, `screenx`, `recliner`) using instanced seating and on-demand rendering (`frameloop="demand"`).
- **BookMyShow-Style Multi-Seat Selection & Comparison:** Select up to **10 seats** independently in 3D or the seat index, persist selections across refreshes, and optionally compare up to **4 seats** side by side with live 3D previews without reserving inventory.
- **Concurrency-Safe Holds & Payment Intent Flow:** PostgreSQL row-level locking (`SELECT ... FOR UPDATE`), partial unique index on active holds, 8-minute expiry sweeps, idempotency keys, and a replay-safe sandbox `PaymentIntent` + HMAC-SHA256 webhook state machine (`pending → succeeded | failed | refund_pending → refunded`).
- **Editorial Dark Cinema UI & Film Archive:** Clean `#09090b` / `#3b82f6` responsive interface (`1440×900` desktop & `390×844` mobile), full-width sticky top navigation, Indian cinema reference archive (`/movies`) with truthful empty-showtime labeling, and signed `SV1.` QR tickets verified by the box-office desk.

---

## Installation Instructions

### Prerequisites
- **Node.js 20+** and `npm`
- **Python 3.13** and [`uv`](https://docs.astral.sh/uv/)
- Local **PostgreSQL 14+** (default port `5433`, **no Docker required**)

### 1. Clone the Repository
```bash
git clone https://github.com/bankutech/seatverse.git
cd seatverse
```

### 2. Start PostgreSQL
On **Windows (PowerShell)**:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/pg.ps1 start
powershell -ExecutionPolicy Bypass -File scripts/pg.ps1 status
```
On **macOS / Linux / Git Bash**:
```bash
bash scripts/pg.sh start
```

### 3. Configure, Migrate & Run the Backend
```powershell
cd backend
uv venv .venv --python 3.13
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 4. Install & Run the Frontend
```powershell
cd ../frontend
npm install
npm run dev
```
Open **http://127.0.0.1:5173** (Vite proxies `/api` and WebSockets to `http://127.0.0.1:8000`).

### Demo Accounts (local development only)
| Role | Email | Password |
| --- | --- | --- |
| Attendee | `demo@seatverse.dev` | `demo1234` |
| Organizer | `organizer@seatverse.dev` | `organizer1234` |
| Admin | `admin@seatverse.dev` | `admin1234` |

---

## Usage Examples

### Check API Health & Readiness
```bash
curl http://127.0.0.1:8000/api/health
# {"status":"ok","database":"ok"}

curl http://127.0.0.1:8000/api/ready
# {"ready":true,"database":"ok","schema_revision":"f1a2b3c4d5e6","payment_provider":"demo"}
```

### Authenticate & Hold Seats
```bash
# 1. Sign in with the local demo attendee account
TOKEN=$(curl -s -X POST http://127.0.0.1:8000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@seatverse.dev","password":"demo1234"}' \
  | python -c "import sys,json; print(json.load(sys.stdin)['access_token'])")

# 2. List events
curl -s http://127.0.0.1:8000/api/events | python -m json.tool | head -n 20

# 3. Hold 2 seats with an idempotency key (replace event_id and seat_ids)
curl -X POST http://127.0.0.1:8000/api/events/1/reservations \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-hold-001" \
  -d '{"seat_ids":[101,102]}'
```

### Create a Sandbox Pending Payment Intent
```bash
curl -X POST http://127.0.0.1:8000/api/payments/intents \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-intent-001" \
  -d '{"reservation_ids":[1,2]}'
```

### Run Verification Suites
```powershell
# Backend tests (isolated PostgreSQL)
cd backend
.\.venv\Scripts\python.exe -m pytest -q

# Frontend lint, unit tests & production build
cd ../frontend
npm run lint
npm test -- --maxWorkers 2
npm run build

# Validate Blender GLB assets
cd ../blender-assets
node source/validate.cjs
```

---

## Configuration

Copy `backend/.env.example` to `backend/.env`. Never commit `.env` files or secrets.

| Variable | Default | Description |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | Runtime mode (`development`, `test`, `production`) |
| `DATABASE_URL` | `postgresql+pg8000://seatverse@127.0.0.1:5433/seatverse` | PostgreSQL connection URL |
| `JWT_SECRET` | dev-only placeholder | Random `>= 32`-char secret required in production |
| `ACCESS_TOKEN_MINUTES` | `720` | JWT / session cookie lifetime in minutes |
| `RESERVATION_TTL_SECONDS` | `480` | Hold duration before unpaid seats expire (8 min) |
| `MAX_SEATS_PER_BOOKING` | `10` | Maximum seats selectable per reservation |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | Comma-separated allowed browser origins |
| `PAYMENT_PROVIDER` | `demo` | Payment gateway mode (`demo` is blocked in production) |
| `RATE_LIMIT_ENABLED` | `true` | Enables auth and booking rate limits |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `20` | Per-IP auth request limit per minute |
| `BOOKING_RATE_LIMIT_PER_MINUTE` | `60` | Per-IP booking/reservation request limit per minute |
| `STATIC_DIR` | *(unset)* | Optional path (e.g. `../frontend/dist`) for single-origin serving |

---

## API Documentation

Interactive OpenAPI docs are served locally at **http://127.0.0.1:8000/api/docs** when the backend is running.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Liveness and database connectivity check |
| `GET` | `/api/ready` | Public | Readiness check including Alembic schema revision |
| `POST` | `/api/auth/register` | Public | Register a new attendee account |
| `POST` | `/api/auth/login` | Public | Sign in and set HttpOnly cookie + return bearer token |
| `POST` | `/api/auth/logout` | Auth | Revoke token and clear session cookie |
| `GET` | `/api/auth/session` | Public | Return current signed-in user or `null` |
| `GET` | `/api/venues` | Public | List venues and capacities |
| `GET` | `/api/events` | Public | Filter published events |
| `GET` | `/api/events/{id}/seats` | Public | Compact seat inventory with ETag caching |
| `POST` | `/api/events/{id}/reservations` | Auth | Transactionally hold up to 10 seats (`Idempotency-Key`) |
| `DELETE` | `/api/reservations/{id}` | Auth | Release an active seat hold |
| `POST` | `/api/bookings` | Auth | Confirm held seats (demo gateway) |
| `GET` | `/api/me/bookings` | Auth | List current user's bookings and signed QR tokens |
| `POST` | `/api/bookings/{ref}/cancel` | Auth | Cancel a booking and release seats |
| `POST` | `/api/bookings/{ref}/check-in` | Staff | Verify and check in a signed `SV1.` QR ticket |
| `POST` | `/api/payments/intents` | Auth | Create a sandbox pending payment intent |
| `GET` | `/api/payments/intents/{ref}` | Auth | Poll payment intent status |
| `POST` | `/api/payments/intents/{ref}/refund` | Auth | Trigger refund flow on an eligible intent |
| `GET` | `/api/movies` | Public | List Indian cinema archive films and linked screenings |
| `GET` | `/api/practice/{format}` | Public | Load a 3D reference auditorium (`standard`, `imax`, `dolby`, `4dx`, `screenx`, `recliner`) |

---

## Contributing Guidelines

1. **Fork & branch** from `main` using a descriptive branch name (e.g. `feat/cinema-lod` or `fix/hold-expiry`).
2. **Keep changes scoped** — preserve existing API contracts, migration history, and authored Blender `.blend`/`.glb` assets.
3. **Never commit secrets or local data** (`backend/.env`, `backend/.pgdata/`, `*.dump`, `frontend/artifacts/`).
4. **Verify before opening a PR:**
   - Backend: `pytest -q` passes against an isolated PostgreSQL database.
   - Frontend: `npm run lint`, `npm test -- --maxWorkers 2`, and `npm run build` pass with zero errors.
   - 3D changes: `node blender-assets/source/validate.cjs` passes with `0 errors`.
5. **Open a Pull Request** summarizing what changed, why, and the test results you ran (include screenshots for UI changes).

---

## License Information

No `LICENSE` file is currently included in this repository. All rights are reserved by the repository owner until an explicit open-source license is added.

---

## Contact & Support

- **Issues & Bug Reports:** [github.com/bankutech/seatverse/issues](https://github.com/bankutech/seatverse/issues)
- **Additional Docs:** [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/API.md](docs/API.md) · [docs/SETUP.md](docs/SETUP.md) · [docs/LIMITATIONS.md](docs/LIMITATIONS.md)
