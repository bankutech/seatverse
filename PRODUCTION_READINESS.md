# SeatVerse 3D — strict final acceptance & local release verification

**Verified 27 December 2026.** Executed inside `C:\Development\Projects\Seat Verse` against uniquely named disposable PostgreSQL databases (`seatverse_test_*`) and isolated local ports (`18011`, `18012`, `18017`). Your live database was untouched. No commit, push, deploy, real payment, credential exposure, or source/Blender deletion occurred.

## Honest release verdict

- **Local portfolio demo:** **READY** (verified end-to-end).
- **Production-equivalent local release:** **READY (single-worker modular monolith)** with all locally reproducible P0/P1 defects resolved and verified.
- **Live commercial launch:** **NOT YET CERTIFIED** — blocked strictly by external prerequisites (real operator feeds, live PSP account/credentials + webhook reconciliation, managed staging/production hosting + TLS + shared store for multi-replica WebSockets/rate-limits, native low-end GPU hardware benchmark, and physical venue/ADA survey).

## Architecture & payment state diagram

```mermaid
flowchart LR
  U[React 19 Cinema & Venue UI] --> R[Three.js / R3F + 62 validated GLBs]
  U --> A[FastAPI Modular Monolith]
  A --> S[Authoritative Screenings -> Distinct Event Inventory]
  A --> P[Pending PaymentIntent + HMAC Webhook + Auto-Refund]
  A --> G[Geometry & Sightline Engine]
  A --> DB[(PostgreSQL 16: Alembic head f1a2b3c4d5e6)]
  A --> Q[HMAC-SHA256 Signed SV1. Door QR Tokens]
```

Allowed `PaymentIntent` transitions:
- `pending` -> `succeeded` (via valid signed `payment.succeeded` while hold is still active)
- `pending` -> `failed` (via valid signed `payment.failed`)
- `pending` -> `refund_pending` -> `refunded` (late authorization after hold expiry or seat conflict)
- `succeeded` -> `refund_pending` -> `refunded` (explicit refund, blocked if booking is checked in)
- Terminal states (`refunded`, `refund_pending`, `cancelled`) ignore late `payment.succeeded` without resurrecting bookings or triggering duplicate refunds.

## Defects reproduced & fixed in this strict acceptance pass

1. **P0 — Screening withdrawal left linked `Event` open for holds (`backend/app/routers/films.py:withdraw`)**
   - Now locks `Screening` and linked `Event` (`SELECT ... FOR UPDATE`), rejects withdrawal if any confirmed booking or active/pending/succeeded/refund_pending `PaymentIntent` exists (`409`), releases any remaining active holds, cancels the linked `Event` (`status="cancelled"`), bumps `inventory_version`, writes an audit log entry, and notifies WebSocket rooms.
2. **P1 — Canonical auditorium overlap (`backend/app/routers/films.py:schedule`)**
   - Collapses whitespace and lowercases `(city, cinema, room)`, checks overlap against both canonical alias strings **and** `(venue_id, canonical_room)` when `venue_id` is supplied, and locks the `Venue` row alongside the admin serialization lock.
3. **P0 — Concurrent `PaymentIntent` idempotency fingerprint & duplicate active intents (`backend/app/services/payment_flow.py`)**
   - Verifies `sorted(existing.reservation_ids) == sorted_ids` on both initial lookup and `IntegrityError` recovery (`409 idempotency_conflict`).
   - Blocks creating multiple active/completed `PaymentIntent`s against the same reservation IDs across different keys (`409 payment_intent_exists`).
4. **P0 — Webhook validation hardening (`backend/app/routers/payments.py`, `backend/app/services/payment_flow.py`)**
   - Strict Pydantic `WebhookPayloadIn` (`extra="forbid"`, explicit `event_type` allowlist); fixed `except ValidationError` ordering before `ValueError` so schema violations return `422` and non-object/malformed JSON returns `400`.
   - Enforces HMAC-SHA256 signature (`X-SeatVerse-Signature`, constant-time `hmac.compare_digest`), optional replay timestamp skew check (`X-SeatVerse-Timestamp`, max `300 s`), `provider == intent.provider` (`409`), `provider_intent_id` match (`409`), `amount_cents` / `currency` match (`409`), and duplicate `event_id` payload-hash comparison (`409 webhook_payload_conflict`).
5. **P0 — Terminal state & duplicate/late refund guards (`backend/app/services/payment_flow.py`)**
   - Late `payment.succeeded` on `refunded`/`refund_pending`/`cancelled` is safely ignored with audit logging; `payment.failed` only transitions from `pending`/`authorized`; `payment.refunded` only transitions from `succeeded`/`refund_pending`.
6. **P1 — Readiness probe & dynamic `max_body_bytes` (`backend/app/main.py`)**
   - `GET /api/ready` checks DB connectivity, `alembic_version` revision when present, and in `production` returns `503` if `alembic_version` is missing or `payment_provider == "demo"`.
   - `security_and_size_guard` reads `get_settings().max_body_bytes` dynamically instead of a stale closure.
7. **P1 — Historical migration freeze & projection readiness**
   - Froze explicit DDL in `backend/migrations/versions/e741db103ac2_cinema.py` (no live ORM imports).
   - Shared `HTMLImageElement` cache + `texture.needsUpdate` + `material.needsUpdate` + `canvas[data-projection-ready]` in `frontend/src/three/Screen.tsx`.
   - Added explicit local timezone abbreviation (`timeZoneName: "short"`) in `frontend/src/lib/format.ts` and `"Illustrative preview:"` label in `frontend/src/pages/ExplorePage.tsx`.

## Exact verification gates

| Gate | Status | Evidence |
| --- | --- | --- |
| Fresh Alembic `upgrade -> downgrade -> upgrade` | **PASS** | Disposable `seatverse_test_mig_verify`: `ea971c6e4659 -> f1a2b3c4d5e6 -> d4a2f7b9e1c3 -> f1a2b3c4d5e6` |
| PostgreSQL `pg_dump` / `pg_restore` rehearsal | **PASS** | Disposable `seatverse_test_bkp_src` -> `seatverse_test_bkp_dst`: exact row-count match (`venues: 5, events: 5, seats: 34158, bookings: 1, screenings: 0, payment_intents: 0, payment_webhook_events: 0`) |
| Backend isolated PostgreSQL `pytest` | **PASS** | **`123 passed, 1 warning in 22.19s`** (`SEATVERSE_TEST_DATABASE_URL=.../seatverse_test_strict`) |
| Isolated 2-worker Uvicorn consistency (`18011`/`18012`) | **PASS** | Both `/api/ready` `200` on `f1a2b3c4d5e6`; competing hold `[201, 409]`; ETag updated `"inv-1-1" -> "inv-1-2"` across workers; shared `Idempotency-Key` `[201, 201]` with single reservation ID `[2]` |
| Frontend `npm run lint` | **PASS** | `0` errors, `0` warnings |
| Frontend `vitest run --maxWorkers 2` | **PASS** | `11` test files, **`74 passed`** |
| Frontend `npm run build` | **PASS** | Exit `0` (`563 ms`), largest chunk `three` at `423.60 kB` (`104.94 kB` gzip), zero chunk warnings |
| Frontend `npm audit --omit=dev` | **PASS** | `found 0 vulnerabilities` |
| GLB validation (`blender-assets/node source/validate.cjs`) | **PASS** | **`62 0 errors 0 warnings`** |
| Isolated built-app Playwright E2E (`18017`, `STATIC_DIR=frontend/dist`) | **PASS** | Freshly migrated & seeded disposable DB (`34,158` seats in `80.71s`): `e2e/release-cinema.spec.ts` **`1 passed (1.4m)`**, both compare canvases texture-ready, zero console/page/model errors |
| Live external PSP sandbox webhook | **UNRUN** | No authorized external PSP credentials configured; production checkout fails closed |
| Cross-worker WebSocket & rate-limiter pub/sub | **CONSTRAINED** | In-process per worker; deploy single uvicorn worker per instance until backed by Redis/shared pub-sub |
| Native low-end GPU hardware benchmark | **UNRUN** | Local browser checks ran under SwiftShader software WebGL |
| Managed staging deploy, TLS & load test | **UNRUN** | Requires external staging infrastructure |

## Quantified résumé bullets (verified)

- Built **SeatVerse 3D** (React 19, TypeScript, Three.js/R3F, FastAPI, PostgreSQL 16) supporting **5 venues / 34,158 configured seats**, **62 validated GLB assets** (`0` errors), on-demand rendering, and production JS chunks capped under **`424 kB`** (`105 kB` gzip).
- Engineered authoritative per-screening event inventory, canonical room overlap locking, row-locked seat holds with partial unique indexes, and a replay-safe `PaymentIntent` / HMAC-SHA256 webhook / auto-refund state machine—verified by **123 backend pytest tests**, **74 frontend Vitest tests**, a **2-worker Uvicorn contention test** (`[201, 409]`, cross-worker ETag sync, idempotent replay `[201, 201]`), and a real **`pg_dump`/`pg_restore`** rehearsal.
- Verified an isolated built-app cinema booking E2E against a freshly migrated (`f1a2b3c4d5e6`) and seeded disposable PostgreSQL database with **0** console/page/model errors, texture-ready eye-level seat comparison views, and explicit local timezone separation.

## 90-second demo script

1. Open `/` (`390×844` mobile and `1440×900` desktop) showing the live authored Blender cinema hero.
2. Open **Night Train to Oslo**, noting the fictional/illustrative disclosure and explicit local timezone (`GMT+5:30`).
3. Enter the 3D explorer, pick two seats, inspect eye-level sightlines, and open **Compare seats** showing both projection-ready side-by-side 3D views.
4. Hold seats, sign in with the local demo account, confirm the demo booking, and display the `SV1.` HMAC-SHA256 signed QR ticket.
5. Finish with the verified gate table (`123` backend, `74` frontend, `62` GLBs, 2-worker contention, `pg_dump`/`pg_restore` parity).

## External blockers to close before live paid launch

- Authorized live operator screening inventory & partner cinema feeds.
- Real payment gateway (Stripe/Razorpay) sandbox/live credentials, webhook delivery, and financial reconciliation.
- Managed staging/production hosting, TLS proxy, shared store for multi-replica WebSockets/rate limits, automated backup monitoring, and load testing.
- Native low-end GPU hardware benchmark, physical venue laser survey, and legal ADA/building-code certification.

## Live runtime fix round (27 December 2026)

### Fixes applied (no live DB mutation)
- **SV-LIVE-03 — WebGL2 context leak & retryable fallback:**
  - `frontend/src/three/VenueCanvas.tsx`: added cached `supportsWebGL2()` helper that releases its probe context immediately via `WEBGL_lose_context`, plus a **Retry 3D preview** button inside the `<Canvas>` fallback.
  - `frontend/src/pages/ScreeningRoom.tsx` & `frontend/src/pages/LandingPage.tsx`: replaced per-mount `document.createElement("canvas").getContext("webgl2")` calls with `supportsWebGL2()` (previously leaked a WebGL2 context on every practice format switch).
- **SV-LIVE-04 — Honest no-hold checkout & row/seat labels:**
  - `frontend/src/pages/CheckoutPage.tsx`: moved `if (!hold)` before the `!user` redirect so guests with no hold immediately see `"Nothing is on hold"`.
  - `frontend/src/pages/LoginPage.tsx`: only displays `"Your seats stay on hold for a few minutes."` when `loadHold()` finds an actual hold in `sessionStorage`.
  - `frontend/src/pages/LandingPage.tsx`: relabeled perspective buttons from `${rowLabel} / ${number}` to `Row ${rowLabel}, Seat ${number}` with explicit `aria-label`.
- **SV-LIVE-05 — Sandbox pending PaymentIntent browser flow:**
  - `frontend/src/lib/types.ts`, `frontend/src/lib/api.ts`, `frontend/src/pages/CheckoutPage.tsx`: added `PaymentIntent` type, `api.createPaymentIntent` / `api.getPaymentIntent`, and an optional `"Create pending payment intent (sandbox)"` button with live status polling (preserving fail-closed commercial mode and demo instant confirm).

### Fresh verification results (this round)
- **Frontend lint (`npm run lint`):** PASS (`0` errors, `0` warnings)
- **Frontend unit tests (`npm test -- --maxWorkers 2`):** PASS (`11` files, **`74 passed`**)
- **Frontend build (`tsc --noEmit && vite build`):** PASS (`469ms`, max chunk `three` `423.60 kB`)
- **Frontend dependency audit (`npm audit --omit=dev`):** PASS (`found 0 vulnerabilities`)
- **Backend tests (`pytest -q --disable-warnings`):** PASS (**`123 passed, 1 warning in 26.08s`**)
- **GLB validation (`node source/validate.cjs`):** PASS (**`62 0 errors 0 warnings`**)
- **Isolated built-app Playwright E2E (`frontend/e2e/live-runtime-fix.spec.ts` on port `18018`, fresh DB `f1a2b3c4d5e6`):** PASS (**`1 passed (1.6m)`**) — verified `/api/ready` (`200 { ready: true, database: "ok" }`), guest empty `/checkout`, guest `/login?next=/checkout`, homepage `Row X, Seat Y` labels, organizer login + immediate reload + `/manage/desk` + sign out, attendee denial (`/manage/desk -> /manage`), Aurora Afterglow (`8,340` seats) 3D render, `/practice` cycling all 6 cinema formats with no leaked WebGL contexts, cinema 2-seat hold -> sandbox pending `PaymentIntent` (`pending`), mobile `375×812` homepage, zero console errors.

### SV-LIVE-01 — Safe upgrade procedure for your live local database (NOT executed)
The running dev backend at `127.0.0.1:8000` (and Vite `5173` proxy) was started before the latest `main.py` edits (`200` on `/api/health`, `404` on `/api/ready`) and your live `seatverse` DB remains untouched at `e741db103ac2`. When ready to upgrade it:

```powershell
# 1. Back up live DB first
pg_dump -h 127.0.0.1 -p 5433 -U seatverse -Fc -f seatverse-backup-pre-f1a2b3c4d5e6.dump seatverse

# 2. Stop the stale Uvicorn process on port 8000, then migrate & restart
Set-Location "C:\Development\Projects\Seat Verse\backend"
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Verify readiness through both backend and Vite proxy
Invoke-RestMethod http://127.0.0.1:8000/api/ready
Invoke-RestMethod http://127.0.0.1:5173/api/ready
```

## Flagship 10-second hero experience & charcoal/blue UI reset (28 December 2026)

- **Clean dark cinema UI reset:** retired the warm-black/gold/`Instrument Serif` left-rail theme for neutral `#09090b` charcoal surfaces, `#fafafa` ink, single `#3b82f6` primary accent, modern sans-serif typography, and a full-width sticky `56px` top bar (`index.css` reduced `110.37 kB` -> `96.68 kB`, serif font chunks removed).
- **Flagship 10-second interactive moment (`HeroCamera.tsx`, `LandingPage.tsx`, `auditorium.css`):**
  - Smooth elevated-arc cubic ease-in-out dolly flight from wide auditorium overview to **Front** (`C-R03-S005`), **Centre** (`C-R08-S005`), **Rear** (`C-R13-S005`), or any clicked chair at `1.15 m` eye level with `prefers-reduced-motion` and `frameloop="demand"` support.
  - Honest model-simulated sightline HUD showing seat code, distance (m), horizontal off-axis angle, vertical elevation angle, and sightline status (`clear (simulated)`).
  - Direct CTAs to **Explore full cinema** (`/events/night-train-to-oslo/explore`), **Compare formats** (`/practice`), and **Compare view** (`/practice?room=standard&seat=...`), plus loading/retry state and accessible **2D** toggle fallback.
- **10-second demo steps:**
  1. Open `/` (`1440×900` desktop or `390×844` mobile) — wide auditorium view loads with authored Blender seating and silent screen projection.
  2. Click **Front** (`C-R03-S005`, `11.06 m`, `17.8° elev`) -> camera arcs down to eye level looking up at the screen.
  3. Click **Centre** (`C-R08-S005`, `16.8 m`, `5.6° elev`) -> sweet-spot eye-level view.
  4. Click **Rear** (`C-R13-S005`, `22.55 m`, `-0.7° elev`) -> elevated row-over-row sightline.
  5. Click **Compare view ↗** or **Explore full cinema ↗** to enter the full 6-format studio or live booking explorer.
- **Fresh verification (this round):**
  - Frontend `npm run lint`: **PASS** (`0` errors, `0` warnings)
  - Frontend `npm test -- --maxWorkers 2`: **PASS** (`11` files, **`74 passed`**)
  - Frontend `npm run build`: **PASS** (`481ms`, max chunk `three` `423.60 kB`)
  - Isolated built-app flagship Playwright capture (`capture-flagship.mjs`, port `18021`): **PASS** (`0` console errors) — verified `Overview`, `Front`, `Centre`, `Rear`, `2D` fallback, and `Mobile Centre` (`390×844`).
  - Baseline preserved: `123` backend tests, `74` frontend tests, `62` validated GLBs.
  - Unverified / external: native low-end GPU hardware FPS benchmark (captures ran under SwiftShader software WebGL), live PSP credentials/webhooks, managed staging/TLS, physical venue/ADA survey.
