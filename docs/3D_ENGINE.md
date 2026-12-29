# 3D engine

## Scene flow

`VenueCanvas` configures the WebGL canvas, camera clipping, pixel ratio cap, and ACES tone mapping. `VenueScene` composes the environment, shell and venue architecture, instanced seats, sight beam, markers, and `CameraRig`. The seat comparison canvases render the same architecture and screen from a fixed seat camera. They also include the seating below 1,000 seats. Larger comparisons omit chairs to keep the cost of multiple concurrent canvases down.

## Seat model and selection

`seatGeometry.ts` builds reusable curved cushion and backrest surfaces, rounded armrests, shell parts, cupholders, hinge details, mounting plates, and support tubes. Seven model classes have distinct proportions and geometry: standard, premium, luxury recliner, VIP leather recliner, theatre, concert, and accessible. Premium adds a lumbar bolster; recliner classes include a leg rest and mechanism; VIP uses a wider silhouette, headrest bolster, and procedural leather-grain map. Venue type and tier choose the model while accessibility takes priority.

`SeatInstances.tsx` groups seats by model class. Padded seats use four instanced meshes for upholstery, shell parts, metal hardware, and cupholders. The instance index maps to the original API seat record, preserving coordinates, yaw, ID, selection and raycasting. Selection colour changes update only affected instances and do not rebuild transform buffers.

Inventories of 1,000 seats or more use coarser curved geometry, simplified armrests and pedestal supports. In large stadiums the standard chair uses two instanced meshes, a continuous 40-triangle moulded seat and a pedestal. Smaller inventories keep the finer surface grids and contact shadows. Small cinemas include a single merged mesh of row and seat plates on the rear shells.

## Camera

The overview uses orbit controls. Selecting a seat animates camera position, orientation, and field of view to the stored seat coordinates plus a 1.15 m eye height. Seated input supports pointer drag, two-pointer pinch, wheel zoom, and arrow keys. The seated camera looks at the primary configured stage, screen, or field target. Escape and the visible control return to the venue.

The seated view is a stationary camera with free look; it does not provide first-person walking. Camera movement through walls is therefore not part of seat inspection. Overview orbit is bounded by distance and polar angle, but does not use a full collision solver.

## Auditorium details and lighting states

Cinema configs now render acoustic side-wall panels, ceiling baffles, speaker cabinets, aisle markers, rear exit doors, a projection booth, lobby flooring and ceiling, a reception counter, entry turnstiles, glazed facade panels, and a SeatVerse entrance sign. The screen has a deep housing and mounting rails. Stage-enabled venues use a bevelled extruded platform, front trim, tubular truss, and lighting cans. These are original procedural meshes built from the config's screen direction and enclosure bounds. They are visual reference geometry, not a construction drawing.

The cinema explorer exposes five house states: house open, pre-show, screening, seat inspection, and emergency preview. They change ambient and directional illumination, screen output, and aisle/exit emissive lighting. Emergency mode is a visual preview only and does not model a certified life-safety system. The cinema facade and auditorium use separate orbit limits. The stair infill follows the gaps between aligned, unrotated seating banks. Other layouts retain the shared tier renderer. Arc and ring decks are divided into segments of at most three degrees.

Arenas have tapered light beams, a perimeter lighting rig and stage monitors. Oval houses have aisle lamps and balcony fascia strips. The theatre has pleated curtains and a furnished set, while the lecture hall has timber slats and a lectern. The stadium has a striped playing surface, a scalloped roof with steel bracing, glazing and landscaped grounds. Camera-facing trees share one instanced mesh. The cinema exterior uses an illustrated city panorama. The projected images on the two seeded shows use local illustration files. If an image fails to load, the screen retains its procedural surface.

## Rendered seat analysis

Seat distance, elevation angle, horizontal off-axis angle, and obstruction estimates are generated on the backend from seat and target coordinates. A playing field takes precedence over its scoreboard. When older inventory still references the scoreboard, the browser recalculates those estimates in memory using the same [geometry rules](GEOMETRY.md). Existing bookings and seat IDs stay unchanged.

## WebGL and device behavior

Pixel ratio is capped, large seat inventories use a lighter instanced seat geometry, and broad venues turn off expensive shadow rendering. There is a React error boundary for render exceptions. A dedicated non-WebGL interactive fallback and automated context-loss recovery are not implemented. See [performance](PERFORMANCE.md).
