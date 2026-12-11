# IMPLEMENTATION CHECKLIST - SandbarCity Web

Legend: [x] done and verified, [~] implemented but not verified, [ ] pending

## Assets
- [x] City environment exported from the real Unreal level (8908 actors)
- [x] City split into 71 streaming chunks + base chunk
- [x] Collider boxes exported (7750)
- [x] Level metadata (player start, sun, lanes, sidewalks, parked cars)
- [x] Player skeletal mesh + 6 animations packed into quinn-full.glb
- [x] Vehicle chassis + 8 wheel sets + vehicles.json
- [x] Pedestrian model (Quinn) + walk/idle clips
- [ ] KTX2 texture compression
- [ ] Meshopt geometry compression
- [ ] Audio assets exported from Unreal
- [ ] LOD levels exported from Unreal for distant meshes

## Gameplay
- [x] Chunked world streaming with unloading
- [x] Rapier physics + city colliders
- [x] Third-person character controller (walk, sprint, jump)
- [x] Character animation state machine
- [x] Drivable vehicles (enter/exit, arcade rigid-body physics)
- [x] Ambient traffic following the exported lane graph
- [x] Pedestrians walking block perimeters
- [x] HUD (speed, prompts, fps)
- [x] Pause menu, restart
- [x] Graphics presets (Ultra Low default, Performance, Balanced, High) + adaptive resolution + FPS cap
- [x] Audio (procedural engine + city ambience, volume setting)
- [ ] Mobile/touch controls

## Delivery
- [x] Local Vite build
- [x] Production build test
- [x] GitHub repository + push (lokesh12dev/SandbarCity-Web)
- [x] Vercel project + production deployment (sandbarcity-web.vercel.app)
- [x] Public URL gameplay verification (Chrome, via CDP)
- [~] Chrome verified; Safari page load verified, interactive test pending automation permission
- [x] Performance benchmarks documented (docs/BENCHMARKS.md)
- [x] Feature parity report (docs/PARITY.md)
