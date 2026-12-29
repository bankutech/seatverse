# SeatVerse — authored Blender asset pack

This directory contains original Blender source assets (not a modification of the SeatVerse app). Rendered views are geometry-simulated design references, not photographs or surveyed venue guarantees.

## Files
- seats/: eight model kinds, each with high-detail LOD0 and lighter LOD1, floor pivot (0,0,0), authoring metres, Blender front -Y; glTF +Y-up front +Z.
- auditoriums/: six complete project reference rooms using the backend-generated seat anchors. Each chair has its original reference seat code, unchanged position/yaw and the frontend's fitted model kind/width. There is a front, centre, rear and side seated camera 1.15 m above the seat anchor, vertical field of view 62 degrees, plus an overview.
- fixtures/: reusable marked asset collections: surround speaker, acoustic panel, aisle light, exit door, projector, ceiling baffle, lobby counter, queue stanchion.
- textures/: selected 1K Poly Haven CC0 surface maps plus sources.json with license URLs/checksums. Original geometry and original visual concepts.
- previews/: Blender renders (not AI-generated mockups or evidence of browser performance).
- source/: reproducible build scripts and reference_layouts.json extracted from existing backend layout generator + current frontend fitted model calculation. It is a code-generated reference, not real venue inventory.
- build_manifest.jsonl / verification.json: actual build and validation results.

## Astra — integration instructions (no app source changed by this asset task)
1. Current renderer is frontend/src/three/SeatInstances.tsx + seatGeometry.ts and backend/app/geometry/layout.py. Preserve runtime seat IDs, availability, pricing, rotY and coordinates. Do not use model instance index as a real booking ID. Reference models use exact seat codes from backend geometry and generated width fit, not a replacement inventory.
2. If exporting, select only the seat's marked collection (SV_SEAT_<KIND>_LOD0 or LOD1); no PREVIEW_ONLY ground/camera/light. Export glTF 2.0 +Y up, meters, local pivot floor; verify +Z faces the target in Three.js. Merge by material/semantic group for instancing. Keep selection coloring on upholstery and seat number plates dynamic. No fixed seat numbers baked into reusable mesh.
3. Preserve fittedModels from seatFit.ts; don't squeeze an accessibility bay into an ordinary chair. The accessible collection is an illustrative open wheelchair space; actual venue accessibility needs measured/certified geometry. Transfer seat is a compact visual fallback, not accessible certification.
4. For whole auditorium reference scenes, export architecture **separately** from SEAT_INSTANCES_reference_codes and CAMERAS_AND_LIGHTS if integrating into live venue shell. Avoid double rendering chairs. Only use that architecture with matching room config; source config may change. Keep current procedural fallback for unknown/edited venues and respect screen center/dimensions/curvature, obstruction boxes, aisles and camera look target.
5. The six room styles in backend/app/reference_rooms.json are standard, IMAX-style (not certified), Dolby-style (not certified), luxury recliner, 4DX-style motion (no simulated effects certification) and ScreenX-style (three reference screen surfaces; not certified). PLF and boutique UI formats are not independent reference-room layouts in the inspected backend snapshot. Do not advertise a new surveyed room without config and evidence.
6. Before replacing the old seat geometry, render same seat on both versions, confirm position <=1 mm for this asset snapshot, unchanged sightline score for unchanged configured geometry, no overlap, correct hover and booking ID, and accessible/transfer behavior. LOD1 variants are available; profile actual render on laptop and use 3D fallback/error state. No claim of 30 FPS without measurement.
7. This pack contains static authored geometry. Real payments, seat availability, audio/film content, operational venue safety and actual motion/recliner simulation are out of scope. Do not add unauthorized movie imagery/recordings or label reference layouts as actual venues.
8. For a cinematic homepage use the actual previews, a live 3D seat-to-view transition, and original authorized artwork. Keep booking correctness and clear labels. No mock functionality or fake reviews.

To open a reference room, navigate to auditoriums and open its .blend in Blender 5.3+. Select the POV_Centre camera (default) or other stored cameras. Keep the shared textures directory beside the folders when copying. All app code remains unchanged.

## Interchangeable cinema screen modules (added)
The `screens/` folder contains all eight formats generated directly from the current frontend `cinemaFormatDimensions`, `applyCinemaFormat`, and `cinemaAcousticLayout` functions applied to the immutable Standard room configuration. For other room configurations, recalculate dimensions and placement from that room's base config rather than copying the standard room's coordinates blindly.

- Standard: frame 1, 16.0 x 7.4 m (one screen)
- IMAX-style: frame 61, 22.2 x 11.8 m curved
- Dolby-style: frame 121, 21.0 x 9.0 m curved; geometric surround/overhead and front speaker assemblies
- ScreenX-style: frame 181, main screen and two side wings displaying portions of one original panorama
- PLF-style: frame 241, 20.6 x 9.8 m curved
- Recliner format: frame 301, 16.8 x 7.6 m curved (does not automatically change booking seats)
- 4DX-style: frame 361, 17.5 x 8.2 m curved and illustrative FX fixtures; no claim of actual motion/wind/water hardware or certified 4DX
- Boutique: frame 421, 13.2 x 6.0 m with warm drapery surround

Open `screens/SeatVerse_8_Format_Switch_DEMO.blend` and scrub the named Timeline markers. The standard reference auditorium, 284 seat anchors, camera, and walls remain fixed; only visual screen/acoustic/FX collections switch. The source frontend format code is used as the authority, not this example's dimensions for every venue. The separate reference rooms have distinct seating inventories; choosing an entertainment format must not mutate a booking or show a false available seat.

Each `SV_FORMAT_...` collection is asset-marked and ready for selective export; exclude preview lights/cameras. The original sunset illustration in textures/seatverse_projection_original.png is project-authored synthetic projection content, not a movie frame. See screen_switch_verification.json for exact Blender-only verification.
