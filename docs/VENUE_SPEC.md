# Venue configuration

The strict version 1.0 Pydantic schema is defined in `backend/app/geometry/schema.py`. It describes venue type and units, enclosure, levels, sections, rows, seats, stage, field, screens, aisles, and sightline obstructions. The server rejects extra keys and validates bounded dimensions and inventory size before storing or previewing a config.

Seat positions and orientations are generated from the venue configuration by `backend/app/geometry/layout.py`. The browser uses the same resolved config for the rendered shell and seat camera. It does not regenerate inventory independently.

Use the organizer venue builder for a live 3D preview, or call `POST /api/venues/preview` with an organizer token to validate and preview JSON without saving it. The API endpoints are listed in [API](API.md), and layout and sightline behavior is documented in [Geometry](GEOMETRY.md).
