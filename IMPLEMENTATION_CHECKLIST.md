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
- [~] Drivable vehicles (enter/exit, Rapier raycast vehicle)
- [x] Ambient traffic following the exported lane graph
- [x] Pedestrians walking block perimeters
- [x] HUD (speed, prompts, fps)
- [x] Pause menu, restart
- [~] Graphics presets
- [ ] Audio (engine, city ambience, footsteps)
- [ ] Mobile/touch controls

## Delivery
- [x] Local Vite build
- [ ] Production build test
- [ ] GitHub repository + push
- [ ] Vercel project + production deployment
- [ ] Public URL gameplay verification
- [ ] Chrome + Safari compatibility test
- [ ] Performance benchmarks documented
- [ ] Feature parity report
