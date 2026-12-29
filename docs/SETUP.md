# Local setup

This project needs Node.js 20+, Python 3.12 or 3.13, `uv`, and PostgreSQL 14 or newer. Playwright Chromium is only needed for browser tests. Follow the copyable commands in the root [README](../README.md#quick-start) to start PostgreSQL, install the backend, migrate and seed the database, then run the API and Vite development server.

The default local API uses PostgreSQL at `127.0.0.1:5433`. `scripts/pg.sh` can initialize and start the extracted local PostgreSQL distribution used during development. Set `SEATVERSE_PG_BIN` when its `bin` directory is elsewhere. Use a disposable database for test runs; see [Testing](TESTING.md).
