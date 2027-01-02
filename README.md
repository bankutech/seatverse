# SeatVerse 3D

![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white) ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=white) ![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)

## Overview

A full-stack venue-exploration prototype using Three.js scenes, venue specifications and seat-selection workflows.

## Key components

- Three.js venue visualization and interactive seat-selection prototype.
- Venue specification, geometry and 3D engine documentation.

## Project structure and technical reference

- [`backend/requirements.txt`](backend/requirements.txt)
- [`frontend/package.json`](frontend/package.json)
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
- [`frontend/index.html`](frontend/index.html)
- [`backend/app/main.py`](backend/app/main.py)
- [`frontend/src/App.tsx`](frontend/src/App.tsx)
- [`docs/API.md`](docs/API.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/DATABASE.md`](docs/DATABASE.md)
- [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md)
- [`docs/SETUP.md`](docs/SETUP.md)
- [`docs/TESTING.md`](docs/TESTING.md)

## Local development

Use a development environment and review the repository's configuration templates before running the application. Configure only your own local values; never commit credentials or use production records.

```bash
cd backend
python -m pip install -r requirements.txt
```

```bash
cd frontend
npm install
npm run dev
```

## Validation commands

The following scripts are declared in the project manifests; this documentation review did not execute them or establish passing results.

- `frontend/package.json`: `build`, `typecheck`, `lint`, `test`, `e2e`

## Scope and limitations

Venue and booking examples are demonstrations unless separately connected to an authorized live provider.
