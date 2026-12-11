# SandbarCity - browser edition

The real SandbarCity city and gameplay, converted from Unreal Engine 5.8 to a
browser-native Three.js game: walk the city, drive the cars, watch the traffic
and the pedestrians, rendered with WebGL2 and simulated with Rapier.

The original Unreal project lives untouched at `../SandbarCity`.

## Run locally

```bash
npm install
npm run dev          # http://localhost:5173
```

## Build

```bash
npm run build        # -> dist/
npm run preview
```

## Deploy

`vercel.json` describes the static Vite deployment. `vercel --prod` deploys.

## How the game was converted

1. `tools/ue_export_city.py` exports the Unreal level (8908 static mesh actors)
   to glTF from inside the Unreal editor.
2. `tools/split_chunks.py` splits the city into 200 m streaming chunks with a
   shared texture set and decimated collision meshes.
3. `tools/compress_textures.mjs` converts the textures to WebP.
4. `tools/ue_export_meta.py` exports level metadata (lanes, lights, spawns),
   characters, animations and vehicle meshes.
5. `src/` implements the gameplay that Unreal provided: character controller,
   drivable cars, traffic AI, pedestrians, streaming, HUD and settings.

The Unreal gameplay source (`../SandbarCity/Source`) was used as the reference
for every reimplemented system.

## Assets

All game assets are derived from the user's own Unreal project. The MeshModeling
and MetaHuman sample assets shipped with Unreal Engine are covered by the Unreal
Engine license (see `../SandbarCity/CREDITS.md`).
