# SeatVerse 3D

SeatVerse 3D is a full-stack web application for exploring venues in 3D before booking seats. Instead of picking from a flat seating chart, users can inspect cinema halls, theatres, concert arenas, auditoriums, and stadiums built from a single JSON venue specification, move the camera to seated eye height (`1.15 m`), compare up to 4 seats side by side, hold up to 10 seats for 8 minutes, and confirm demo bookings with HMAC-SHA256 signed QR tokens.

Sightline values and previews are geometry simulations derived from the venue model rather than photographs, laser surveys, or certified acoustic/ADA measurements. Payments run in demo mode only.

![SeatVerse 3D hero auditorium overview](docs/screenshots/hero-overview.png)

## Screenshots

| Eye-level centre seat view | Side-by-side 2-seat comparison |
| --- | --- |
| ![Eye-level centre seat view](docs/screenshots/seat-view-centre.png) | ![Side-by-side comparison](docs/screenshots/compare-views.png) |

| Film archive (`/movies`) | Events listing (`/events`) |
| --- | --- |
| ![Film archive](docs/screenshots/movies-archive.png) | ![Events listing](docs/screenshots/events-listing.png) |

## Interesting techniques

- **On-demand WebGL rendering and context recovery:** The 3D views use [`frameloop="demand"`](https://r3f.docs.pmnd.rs/api/canvas#props) so idle scenes do not burn GPU frames. A cached WebGL2 probe checks capability once and releases the test context immediately via the [`WEBGL_lose_context`](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_lose_context) extension, while the canvas listens for [`webglcontextlost` and `webglcontextrestored`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event) and exposes a manual retry fallback.
- **Scroll reveals without React re-renders:** Section reveals in [`frontend/src/lib/useScrollEffects.ts`](frontend/src/lib/useScrollEffects.ts) use [`IntersectionObserver`](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API) to add visibility classes once elements enter the viewport, and scroll progress updates a transform directly inside [`requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) with passive listeners. Both respect [`prefers-reduced-motion`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion).
- **CSS container queries for responsive film posters:** Poster overlays inside [`frontend/src/pages/cinema.css`](frontend/src/pages/cinema.css) declare `container-type: inline-size` and scale typography with `cqi` units via [CSS container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries) so titles fit across 5-column desktop, 3-column tablet, and 2-column mobile grids.
- **Abortable fetches and ETag caching:** Data loaders pass an [`AbortController`](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) signal so stale route or filter requests cancel cleanly. Large seat inventory payloads use conditional [`If-None-Match` / `ETag`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/ETag) requests to avoid re-sending unchanged JSON across thousands of seats.
- **Cryptographic tokens and replay-safe writes:** Passwords use Python's standard-library `scrypt`, sessions use HttpOnly cookies with bearer support, door QR codes carry HMAC-SHA256 signatures, and booking/payment writes accept `Idempotency-Key` headers backed by PostgreSQL row locks (`SELECT ... FOR UPDATE`) and partial unique indexes.
- **Elevated-arc camera dolly:** [`frontend/src/three/HeroCamera.tsx`](frontend/src/three/HeroCamera.tsx) interpolates camera position with cubic ease-in-out and a sine-based vertical lift clamped below the ceiling height so seat-to-seat transitions clear foreground backrests before settling at eye level.
- **Texture readiness signaling:** [`frontend/src/three/Screen.tsx`](frontend/src/three/Screen.tsx) caches loaded projection images at module scope, forces material/texture updates, and writes a `data-projection-ready` attribute on the canvas so side-by-side comparison views and automated tests wait for painted frames instead of blank planes.

## Non-obvious technologies and libraries

<p align="left">
  <a href="https://r3f.docs.pmnd.rs/"><img alt="React Three Fiber" src="https://img.shields.io/badge/React%20Three%20Fiber-9-000000?style=for-the-badge&logo=react&logoColor=61DAFB" /></a>
  <a href="https://threejs.org/"><img alt="Three.js" src="https://img.shields.io/badge/Three.js-0.188-000000?style=for-the-badge&logo=three.js&logoColor=white" /></a>
  <a href="https://zustand-demo.pmnd.rs/"><img alt="Zustand" src="https://img.shields.io/badge/Zustand-5-443E38?style=for-the-badge" /></a>
  <a href="https://vite.dev/"><img alt="Vite" src="https://img.shields.io/badge/Vite%208%20%2B%20Rolldown-646CFF?style=for-the-badge&logo=vite&logoColor=white" /></a>
  <a href="https://fastapi.tiangolo.com/"><img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" /></a>
  <a href="https://www.sqlalchemy.org/"><img alt="SQLAlchemy" src="https://img.shields.io/badge/SQLAlchemy%202-D71F00?style=for-the-badge&logo=sqlalchemy&logoColor=white" /></a>
  <a href="https://alembic.sqlalchemy.org/"><img alt="Alembic" src="https://img.shields.io/badge/Alembic-Migrations-2B2B2B?style=for-the-badge" /></a>
  <a href="https://www.postgresql.org/"><img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL%2016-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" /></a>
  <a href="https://github.com/tlocke/pg8000"><img alt="pg8000" src="https://img.shields.io/badge/pg8000-Pure%20Python-3776AB?style=for-the-badge&logo=python&logoColor=white" /></a>
  <a href="https://www.blender.org/"><img alt="Blender" src="https://img.shields.io/badge/Blender-GLB%20LODs-F5792A?style=for-the-badge&logo=blender&logoColor=white" /></a>
  <a href="https://vitest.dev/"><img alt="Vitest" src="https://img.shields.io/badge/Vitest-74%20Passed-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" /></a>
  <a href="https://playwright.dev/"><img alt="Playwright" src="https://img.shields.io/badge/Playwright-E2E-2EAD33?style=for-the-badge&logo=playwright&logoColor=white" /></a>
  <a href="https://fonts.google.com/specimen/Instrument+Sans"><img alt="Instrument Sans" src="https://img.shields.io/badge/Font-Instrument%20Sans%20Variable-111114?style=for-the-badge&logo=googlefonts&logoColor=white" /></a>
</p>

- [**React Three Fiber**](https://r3f.docs.pmnd.rs/) and [**Drei**](https://drei.docs.pmnd.rs/) — React renderer and helpers over [**Three.js**](https://threejs.org/), used to manage instanced seating meshes (`InstancedMesh`), camera rigs, and demand-based invalidation.
- [**Zustand**](https://zustand-demo.pmnd.rs/) — Minimal state store for auth hydration and persistent multi-seat selection (`sessionStorage`) without Context provider nesting.
- [**pg8000**](https://github.com/tlocke/pg8000) — Pure-Python PostgreSQL driver used instead of `psycopg` so the backend runs cleanly on Windows ARM64 without native C compiler setup.
- [**Alembic**](https://alembic.sqlalchemy.org/) — Schema migrations over [**SQLAlchemy 2**](https://www.sqlalchemy.org/), including frozen historical DDL and partial indexes for active reservation expiry sweeps.
- [**Rolldown**](https://rolldown.rs/) via [**Vite 8**](https://vite.dev/) — Custom `codeSplitting.groups` keep every emitted JavaScript chunk under `500 kB` (splitting `three`, `three-core`, `react`, `r3f`, and `drei`).
- [**qrcode-generator**](https://github.com/kazuhikoarase/qrcode-generator) — Zero-dependency QR matrix generation rendered client-side for signed `SV1.` ticket payloads.
- [**Vitest**](https://vitest.dev/) and [**Playwright**](https://playwright.dev/) — Unit tests with jsdom plus end-to-end tests running against SwiftShader WebGL and isolated disposable PostgreSQL databases.
- [**Instrument Sans Variable**](https://fonts.google.com/specimen/Instrument+Sans) (via [`@fontsource-variable/instrument-sans`](https://www.npmjs.com/package/@fontsource-variable/instrument-sans)) — Self-hosted variable grotesque font loaded once for both display headings and body text.

## Project structure

```text
seatverse/
├── .github/
│   └── workflows/
├── backend/
│   ├── app/
│   │   ├── geometry/
│   │   ├── routers/
│   │   └── services/
│   ├── migrations/
│   │   └── versions/
│   └── tests/
├── blender-assets/
│   ├── auditoriums/
│   ├── fixtures/
│   ├── glb/
│   └── source/
├── docs/
├── frontend/
│   ├── e2e/
│   ├── public/
│   │   └── models/
│   └── src/
│       ├── components/
│       ├── hooks/
│       ├── lib/
│       ├── pages/
│       ├── store/
│       ├── styles/
│       ├── test/
│       ├── three/
│       └── venue-engine/
├── scripts/
├── .gitignore
├── PRODUCTION_READINESS.md
└── README.md
```

- [`.github/workflows/`](.github/workflows/) — CI pipeline definitions.
- [`backend/app/`](backend/app/) — FastAPI application, ORM models, settings, security helpers, and WebSocket room state.
- [`backend/app/geometry/`](backend/app/geometry/) — Shared venue schema, procedural seating layout generator, and ray-box sightline calculator.
- [`backend/app/routers/`](backend/app/routers/) — HTTP route handlers for auth, venues, events, bookings, desk check-in, films, trials, and sandbox payment intents.
- [`backend/app/services/`](backend/app/services/) — Transactional booking, inventory caching, idempotency, payment state machine, and audit logging.
- [`backend/migrations/`](backend/migrations/) — Alembic migration scripts targeting PostgreSQL 16.
- [`backend/tests/`](backend/tests/) — Backend `pytest` suite covering auth, concurrency, security, sightlines, and payment webhooks.
- [`blender-assets/`](blender-assets/) — Source `.blend` files, exported GLB models, and validation scripts (`62` validated GLBs).
- [`docs/`](docs/) — Technical notes covering architecture, API contracts, database design, geometry, 3D rendering, and known limitations.
- [`frontend/e2e/`](frontend/e2e/) — Playwright end-to-end specs for booking, comparison, auth persistence, and runtime checks.
- [`frontend/public/models/`](frontend/public/models/) — Runtime GLB seat models served to the 3D scene (`LOD0` and `LOD1`).
- [`frontend/src/pages/`](frontend/src/pages/) — Route-level views (landing hero, `/movies`, events, 3D explorer, comparison, checkout, bookings, and staff desk).
- [`frontend/src/three/`](frontend/src/three/) — React Three Fiber scene graph, instanced chairs, camera rigs, lighting presets, and projection screen shader.
- [`frontend/src/venue-engine/`](frontend/src/venue-engine/) — Pure TypeScript camera math, cinema format presets, seat scoring, and sightline calculations shared by 3D and 2D views.
- [`frontend/src/styles/`](frontend/src/styles/) — Design tokens, base rules, and responsive layout styles.
- [`scripts/`](scripts/) — Local PostgreSQL lifecycle and backup/restore helpers (`pg.ps1` and `pg.sh`).
- [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md) — Test results, multi-worker contention evidence, backup/restore parity, and external blockers.
