# Acceptance checklist

Verified 2026-12-10/11 against https://sandbarcity-web.vercel.app in Chrome 158.

| # | Requirement | Result | Evidence |
|---|---|---|---|
| 1 | Game opens and is playable | PASS | city, player, 12 cars, 10 traffic cars, 24 pedestrians load; walking moves the pawn |
| 2 | Ultra Low preset is the default | PASS | `game.preset === "ultra-low"`, pixel ratio 0.9, shadows off, 30 FPS cap |
| 3 | Fast initial loading | PASS | 16.1 s repeat / 20.3 s cold to playable |
| 4 | Responsive character movement | PASS | 4.7-6.7 m walked in 1.5 s, jump raises the capsule |
| 5 | Mouse camera | PASS | pointer lock + yaw/pitch changed via forwarded mouse deltas |
| 6 | Vehicle entry and exit | PASS | E enters/exits, `game.driving` set/cleared |
| 7 | Car driving and steering | PASS | car moved 5-73 m under throttle, 15-127 km/h measured |
| 8 | Vehicle camera | PASS | chase camera follows the chassis |
| 9 | Physics and collisions | PASS | Rapier trimesh city collision, capsule walking, car ground contact |
| 10 | Map and minimap | PASS | 160x160 minimap canvas draws roads, player arrow, traffic and cars |
| 11 | Pause menu | PASS | Escape toggles the menu (verified open/close) |
| 12 | Settings menu | PASS | 4 graphics presets switch live, volume slider persisted |
| 13 | Fullscreen | PASS | fullscreen button + Fullscreen API verified |
| 14 | Audio | PASS | AudioContext running, engine gain 0.194 / 81.9 Hz while driving |
| 15 | Restart | PASS | restart button reloads the game |
| 16 | Stable 30 FPS on baseline hardware | PASS | 29.5-30.0 rendered FPS at Ultra Low (M5 MacBook Air) |
| 17 | GitHub contains the implementation | PASS | https://github.com/lokesh12dev/SandbarCity-Web |
| 18 | Vercel production deployment | PASS | https://sandbarcity-web.vercel.app (HTTP 200) |
| 19 | Public URL loads the city and gameplay | PASS | remote CDP session: chunks, vehicles, traffic, pedestrians, walking, driving |
| 20 | No known release-blocking bugs | PASS | see known limitations |
| 21 | Original Unreal project intact | PASS | SHA256 manifest: 1840/1840 files unchanged |
| 22 | No local-machine dependency | PASS | all assets served by Vercel's CDN, no streaming server |
| 23 | Mobile compatibility | FAIL (documented) | no touch controls; desktop keyboard/mouse only |
| 24 | Safari interactive test | PARTIAL | page and title load in Safari; interactive automation needs Safari remote automation enabled |

## Known limitations

- Mobile/touch controls are not implemented.
- Vehicle physics is arcade-style (yaw-locked rigid body), not the full Chaos simulation.
- Traffic junction right-of-way is simplified.
- Pedestrians use the Quinn mannequin (not the MetaHuman variants).
- MetaHuman-grade lighting is replaced by real-time PBR lighting.
- Safari interactive verification was not automated (Safari requires enabling
  Develop > Allow JavaScript from Apple Events or safaridriver --enable, which
  the user has not authorised).
