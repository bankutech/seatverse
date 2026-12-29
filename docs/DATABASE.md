# Database

PostgreSQL is the source of truth for users, venues, events, seat inventory, reservations, bookings, and audit entries. SQLAlchemy mappings are in `backend/app/models.py`; Alembic owns schema changes in `backend/migrations/`.

Seat state changes run through the booking and inventory services. Active reservations are protected by row locks and a partial unique index on active reservation seats. A transaction updates the reservation or booking and the event inventory version before WebSocket subscribers receive a change.

Backend tests use a separate `seatverse_test` database and reset its schema. Do not point test environment variables at production data. The database and booking behavior are covered by [Testing](TESTING.md); API operations are described in [API](API.md).
