# SandbarCity - Unreal to browser parity report

Every system in the Unreal project (`../SandbarCity/Source`) mapped to its
browser implementation. Nothing is removed silently: anything not converted is
listed with the reason.

| # | Unreal system | Browser implementation | Status |
|---|---|---|---|
| 1 | City level `Lvl_City_Clean` (8908 static mesh actors, 8408 meshes, 440 materials) | exported to glTF, split into 71 streaming chunks, WebP textures | converted |
| 2 | Player character `BP_CleanPlayer` (third-person, spring arm camera) | Quinn skeletal mesh, 6 animation clips, Rapier capsule + orbit camera | converted |
| 3 | Enter / exit vehicles (`ASandbarCityCharacter::DoInteract`) | `E` to enter / exit the nearest car | converted |
| 4 | Drivable vehicles (`ACityVehiclePawn`, Chaos wheeled vehicle) | arcade rigid body with engine force, steering, lateral grip, handbrake | approximated (physics model differs, driving feel preserved) |
| 5 | Vehicle chase camera (spring arm, orbit, recentre) | chase camera with mouse orbit | converted |
| 6 | Traffic AI (`UCityTrafficDriverComponent`) | cars follow the exported 64-lane spline graph | converted (junction right-of-way simplified) |
| 7 | Pedestrians (`ACityPedestrian`) walking block perimeters | pooled animated walkers on the same block layout | converted |
| 8 | Traffic spawners (7) | ambient traffic cars | converted |
| 9 | Pedestrian spawner (210 peds) | 24 pooled pedestrians around the player | scaled down for browser memory, same behaviour |
| 10 | Sun / sky / fog | directional sun from the exported rotation, gradient sky dome, exponential fog | converted |
| 11 | Vehicle engine audio | procedural WebAudio engine + city ambience | substituted (original sound assets are not in the glTF export) |
| 12 | Lumen global illumination | baked material colours + hemisphere/directional lighting | approximated |
| 13 | MetaHuman pedestrian variants | Quinn mannequin for all pedestrians | simplified (MetaHuman rendering is far too heavy for the browser target) |
| 14 | Nav mesh path finding for pedestrians | block-perimeter walking (same rectangles the spawner uses) | simplified |
| 15 | Chaos vehicle damage / wheels simulation | visual wheel spin & steering only | simplified |

## Asset conversion

- Unreal level -> glTF 2.0 via the engine's own glTF exporter (lossless geometry/material export).
- PNG textures -> WebP (220 MB -> 17 MB).
- Geometry -> chunked; meshopt compression applied to chunk buffers.
- Characters and vehicles -> separate GLB files with skins/animations preserved.

## Known limitations

- Vehicle physics is arcade-style rather than the full Chaos simulation.
- Traffic junction arbitration is simplified (no right-of-way waiting).
- Pedestrians use one mannequin instead of the MetaHuman variants.
- No mobile touch controls yet (desktop keyboard/mouse only).
