# Deployment notes

The repository includes a FastAPI application and a Vite production build. Configure secrets and database URLs through environment variables; never deploy the example JWT secret. Set production CORS origins explicitly and serve the application behind HTTPS.

## Required production settings

| Variable | Production value | Notes |
| --- | --- | --- |
| `ENVIRONMENT` | `production` | Enables the startup checks in `backend/app/config.py`. |
| `JWT_SECRET` | random, 32+ characters | The app refuses to start with the development default. |
| `PAYMENT_PROVIDER` | a real provider name (not `demo`) | `demo` is rejected in production; `unconfigured` starts the API but every charge is refused. |
| `CORS_ORIGINS` | your public origin(s) | Comma-separated. Only needed when the API is on a different origin than the SPA. |
| `DATABASE_URL` | your PostgreSQL URL | Default points at the local `127.0.0.1:5433` database. |
| `DEMO_USERS_ENABLED` | `false` | Removes the seeded demo password hints from the login screen. |
| `STATIC_DIR` | `../frontend/dist` | Optional. Serves the built SPA from the same origin as the API. |

Start the API with one worker: `uvicorn app.main:app --host 127.0.0.1 --port 8000` (place a TLS-terminating reverse proxy in front of it). WebSocket rooms, rate limits, and the inventory response cache are process-local, so run one API worker until those services use shared infrastructure. The payment adapter is demo-only and unconfigured by default, and no external payment or ticket provider is configured. A production rollout therefore needs an actual payment integration and operational review before accepting money or representing inventory as provider-backed.

## Single-origin hosting with `STATIC_DIR`

When `STATIC_DIR` points at the Vite build output (`frontend/dist`), the API also serves the SPA:

- `/assets/*` is mounted with `Cache-Control: public, max-age=31536000, immutable` (file names carry a content hash).
- `index.html` is returned with `Cache-Control: no-cache` for any non-API path that is not a real file, so client-side routes such as `/events/aurora-afterglow-world-tour/explore` work on a hard refresh and a new deploy is picked up immediately.
- Unknown `/api/*` paths still return the JSON 404 envelope.
- Security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`) are added to every response; API responses also get `Cache-Control: no-store` and a restrictive CSP.
- The frontend uses same-origin `/api` and `/api/ws` paths in the build, so no CORS entry is needed for the single-origin case.

Verified locally on port 8010 with `ENVIRONMENT=production`, a random `JWT_SECRET`, `PAYMENT_PROVIDER=unconfigured` and `STATIC_DIR=../frontend/dist`: `/`, `/events`, the deep link `/events/aurora-afterglow-world-tour/explore`, `/favicon.svg` and `/api/health` returned 200 with the headers above.

## Frontend build notes

- `npm run build` runs `tsc --noEmit && vite build`. Every route is a separate chunk (`React.lazy`); three.js lives in its own `react-three` chunk of about 939 kB (247 kB gzip) and is fetched only by pages that render 3D.
- `npm audit --omit=dev` reported **0 vulnerabilities** at the time of writing (December 2026). Re-run it on each dependency update.
- The first-paint loader is inline in `index.html`; it has no external dependency and disappears after React renders.

The backend production checks are in `backend/app/config.py`. API behavior and current system limits are described in [API](API.md), [Architecture](ARCHITECTURE.md), and [Limitations](LIMITATIONS.md).
