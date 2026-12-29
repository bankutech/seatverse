# India pilot · engineering record

## Before changes

The current development database has 34,158 positions, including 284 in Lumen. The previous report used 178 in Lumen. Preserve all five events and the existing booking. A local pg_dump restore rehearsal verified 12 public tables. The isolated baseline passed 105 backend and 71 frontend tests and TypeScript checks. The test harness drops tables, so use a dedicated disposable database.

- Keep React, Vite, Three.js, FastAPI, SQLAlchemy and PostgreSQL. Preserve the event, account, venue builder, checkout and desk routes. The current project already has curved screens, camera presets, eight room templates and a 22 m comparison neighbourhood.
- The explorer previously selected and inspected in one action. Layout variants could change a screen without changing the inventory. The existing reference event checkout requires a user. A public simulation needs a separate inventory and receipt namespace.
- Venue changes can change old event geometry. Existing inventory construction checks only the preceding row in the same section. That misses seat backs from a different block. Recheck 105-R01-S001 and auditorium C-R01-S002. Do not assume all historical contact flags are errors.
- The app lacks an Indian film catalogue, moderated movie reviews and official partner listings. The local payment gateway is for demonstrations. No live cinema partner, commercial metadata licence or payment credentials have been established. Do not infer occupancy, a certification, availability or verified accessibility from an illustrative model.
