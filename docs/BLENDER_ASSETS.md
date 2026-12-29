# Blender asset workflow

Blender was not found on the development machine during this repository audit. The current application therefore uses procedural Three.js geometry, including the instanced chair and cinema architecture. Blender is not required at application runtime.

There is no checked-in Blender source, GLB/GLTF asset, Blender texture atlas, Draco/Meshopt loader, or asset build command yet. The `model_url` database field is not consumed by the venue renderer. Do not treat planned assets as implemented.

The app uses AI-generated artwork in `frontend/public` for the event posters, cinema projection, city panorama and oak tree cutouts. These files and the procedural canvas textures are independent of the Blender workflow.

## Future asset handoff

When Blender is available, model original assets that match the venue's metre scale and keep the source `.blend` file beside the export. Start with one chair and one speaker, then compare them against the procedural model before adding a runtime loader. Keep seat variants as reusable geometry and preserve the backend's seat position, yaw, and ID mapping.

For each asset, record the Blender version, source file, dimensions, polygon count, texture dimensions, license/provenance, and export settings. Use glTF 2.0, named meshes and materials, applied transforms, UVs for authored textures, and a tested compression path. Add LOD only when a measured venue or device needs it. Any loader or asset URL must have a browser-visible failure state and clean up GPU resources when a venue unmounts.
