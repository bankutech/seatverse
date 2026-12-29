# Geometry engine

The backend is the source of truth for seat coordinates, orientation, numbering, tier, accessibility, and sightline inputs. `backend/app/geometry/layout.py` implements straight, arc, and ring section layouts and resolves event-specific overrides. `backend/app/geometry/sightlines.py` estimates target distance, angles, obstruction intersections, and a disclosed 1–5 heuristic.

The frontend consumes the generated coordinates in `frontend/src/three/SeatInstances.tsx` and `frontend/src/venue-engine/`. Seat models are reusable meshes placed at the backend positions; the frontend does not change seat identity or move inventory coordinates. See [Geometry](GEOMETRY.md) for the coordinate and rating rules and [3D engine](3D_ENGINE.md) for the current renderer.
