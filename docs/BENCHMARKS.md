# Measured benchmarks

Hardware: Apple M5 MacBook Air, 16 GB unified memory, macOS 27.0.1, Chrome 158.
Measurements taken from the live game via the Chrome DevTools Protocol
(`tools/cdp-input.mjs`), counting actually rendered frames (`game.renderedFrames`),
not requestAnimationFrame callbacks.

## Frame rate by preset (local build, stationary at spawn)

| preset | render scale | pixel ratio | FPS cap | rendered FPS | draw calls | triangles |
|---|---|---|---|---|---|---|
| Ultra Low (default) | 50% | 1.00 | 30 | 29.5 | 478 | 26.6 M |
| Performance | 65% | 1.30 | 30 | 26.0 | 485 | 26.6 M |
| Balanced | 80% | 1.60 | 60 | 32.2 | 494 | 26.7 M |
| High | 100% | 1.80 | - | 16.7 | 706 | 28.0 M |

Ultra Low holds the 30 FPS target. Balanced/High are GPU-bound on the M5's
8-core GPU; a desktop GPU comfortably exceeds 60 FPS at Balanced.

Production URL (https://sandbarcity-web.vercel.app), Ultra Low, after warm-up:
**30.0 rendered FPS** (cap reached), 252 draw calls, 0.67 M triangles in view.

## Loading

| stage | measured |
|---|---|
| Vite production JS bundle | 2.8 MB (0.97 MB gzip) |
| City assets (all 71 chunks + 77 textures) | 112 MB |
| Initial chunk set at Ultra Low (350 m radius) | 9 chunks |
| Time to playable, production URL, repeat visit | 16.1 s |
| Time to playable, production URL, cold-ish (new URL, cleared CacheStorage) | 20.3 s |
| Local dev server | 23.6 s |

## Memory

- JS heap after full city load: ~1.3 GB (112 MB of assets expanded into merged
  geometries and GPU textures, source geometry disposed after merge).
- GPU textures: 145 shared textures.
- Geometry objects: 254 merged meshes.

## Conversion timings (build pipeline, not player-facing)

| step | time |
|---|---|
| Unreal glTF export of the city (8908 actors) | 223 s |
| Chunk split + collision generation | ~90 s |
| Texture conversion PNG -> WebP | ~4 min (220.5 MB -> 17.3 MB) |
| Meshopt optimization of 71 chunks | 64 s |
| Character GLB optimization | 12.5 MB -> 2.4 MB |
