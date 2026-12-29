# Performance

## Current choices

- Seats are grouped by model class. Four `InstancedMesh` parts cover upholstery, shell, hardware and cupholders for each populated class instead of creating React objects per seat.
- Seat geometry and architecture geometry are reused within the canvas.
- Venue inventory is generated server-side and sent as a compact column-oriented response.
- The event inventory response supports ETag revalidation and a bounded in-process cache.
- Canvas pixel ratio is capped; curved seat grids use a coarser level for venue inventories of at least 1,000 seats.
- Explorer pixel ratio is capped at 1.25 for inventories of 1,000 or more seats and 1.1 for inventories of 5,000 or more seats; smaller venues can use up to 1.75.
- Broad venue scenes disable dynamic shadow casting based on enclosure size.
- Compare scenes render architecture without shadows at a lower pixel ratio.

## Measurements and verification

The Playwright browser run uses headless Chromium and SwiftShader. It verifies flows and captures renders, but it is not a GPU frame-time benchmark, mobile device benchmark, browser memory measurement, or load test. Do not infer an FPS target from the presence of instancing or DPR caps.

Run the build and browser checks described in [testing](TESTING.md). For a meaningful device measurement, record browser, GPU, DPR, venue, seat count, warm/cold load, and frame-time distribution. Use a real GPU for production performance figures; software WebGL results are not interchangeable.

## Known work

Geometry instancing is used for seats, but much of the detailed architecture is currently separate meshes. Scene-level visibility pausing, device-tier quality selection, LOD assets, texture compression, Web Workers, and automated memory/context-loss checks are not implemented.
