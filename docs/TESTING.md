# Testing

## Prerequisites

- Node.js 20 or newer and npm.
- Python 3.13 and `uv`.
- PostgreSQL on `127.0.0.1:5433` for backend and end-to-end tests.
- Playwright Chromium for browser tests.

Start the local PostgreSQL instance from the repository root:

```bash
bash scripts/pg.sh start
```

Set up dependencies and the database:

```bash
cd backend
uv venv .venv --python 3.13
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.venv/Scripts/python.exe -m alembic upgrade head
.venv/Scripts/python.exe -m app.seed --reset
```

## Checks

```bash
cd frontend
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e
```

Backend checks:

```bash
cd backend
.venv/Scripts/python.exe -m pytest -q
```

End-to-end tests use the project Playwright config, which starts or reuses the API and Vite servers. The backend suite creates the `seatverse_test` database if needed and resets its test schema. Do not run the test suite against a production database.

## Reporting

Latest observed run on this Windows 11 ARM64 machine (26 December 2026): backend pytest **92 passed** in 10.5 s; frontend unit tests **52 passed** (8 files); typecheck, lint and production build passed; `npm audit --omit=dev` reported 0 vulnerabilities; Playwright E2E **9 passed in 5.5 minutes** using headless Chromium and SwiftShader (re-run after the rail-navigation redesign). The E2E suite includes a cinema tour with screenshots, an 8,340-seat arena seat-view case, two-seat hold and checkout, side-by-side comparison, organizer venue creation, role authorization, and smoke routes (landing hero, events catalogue, not-found page).

Production serving was checked by hand: the production build was served by FastAPI on `127.0.0.1:8010` with `ENVIRONMENT=production`, a random `JWT_SECRET`, `PAYMENT_PROVIDER=unconfigured` and `STATIC_DIR=../frontend/dist`. `/`, `/events`, `/events/aurora-afterglow-world-tour/explore`, `/favicon.svg` and `/api/health` returned 200; `/assets/*` carried `Cache-Control: public, max-age=31536000, immutable`; `index.html` carried `no-cache`; unknown `/api/*` paths returned the JSON 404 envelope.

The large venue uses a coarse curved seat LOD and DPR cap in browser tests. SwiftShader has much slower UI and rendering work than a GPU-backed browser, so the full browser suite takes several minutes. These results prove flows in the local demo stack; they do not establish real-GPU performance, mobile behavior, production payment integration, or venue survey accuracy. See [performance](PERFORMANCE.md) and [limitations](LIMITATIONS.md).
