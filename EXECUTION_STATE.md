# EXECUTION STATE - SandbarCity Web

Last update: 2026-12-10 (late evening, OpenCode session)

## Where we are

Playable browser prototype of the real SandbarCity city runs locally in Chrome
(Vite dev server, http://localhost:5173/): streamed city chunks, Rapier physics
with 7750 building colliders, third-person Quinn character with 6 animations,
12 drivable cars, 10 ambient traffic cars, 24 pedestrians.

## Verified measurements (M5 MacBook Air, 16 GB)

| item | value |
|---|---|
| UE city glTF export (8908 static mesh actors) | 222.6 s -> 281 MB (70.7 MB geometry, 207 MB PNG textures) |
| Chunk split (71 chunks + base, 200 m cells) | ~30 s |
| Browser load, 71 chunks, unoptimized | 22.9 s |
| Draw calls before merging | 13 969 |
| Draw calls after per-chunk material merge | 1 700 |
| Triangles per frame (full city visible) | ~26 M |
| Viewer FPS | 29.1 |
| Game FPS (city + 24 peds + 22 cars) | ~20 |

## Completed

- UE export pipeline proven (glTF exporter via Python in editor).
- City chunked for streaming, collider manifest generated from the same glTF.
- Level metadata (player start, sun, 64 traffic lanes, pedestrian layout, 12 parked cars).
- Characters/animations exported and packed (quinn-full.glb with 6 clips).
- Vehicle assets exported (shared chassis + 8 wheel sets + vehicles.json).
- Browser game skeleton: chunk streaming, physics, player, vehicles, traffic, pedestrians, HUD, pause menu.

## Next action

1. Read the backgrounded input test result (walk + mouse look via CDP).
2. Fix any runtime issues it reveals.
3. Add audio + quality presets + final polish.
4. Optimize assets (KTX2 textures, meshopt geometry).
5. Commit to GitHub, deploy to Vercel, verify the public URL.

## Update (collision + streaming)

- Collision is now exact triangle-mesh (Rapier trimesh) built from the real city
  geometry, decimated on a 40 cm grid at export time (`collision_<chunk>.bin`).
- Trimesh creation is expensive (~seconds per chunk) so it streams: chunks near
  the player get colliders first (5 built at spawn, 33 queued), the rest are
  built in the background as the player moves.
- Box-collider approximation was abandoned: building bounding boxes overhang
  the streets and wedged cars/players inside invisible walls.
- Vehicles use an arcade rigid body (yaw-locked) instead of Rapier's raycast
  vehicle, which did not produce traction on this setup; drove 5 m in 2 s at
  39 km/h in the automated test.
- Dev credentials found: GitHub HTTPS token in the macOS keychain (user
  lokesh12dev), Vercel CLI auth at ~/Library/Application Support/com.vercel.cli.
