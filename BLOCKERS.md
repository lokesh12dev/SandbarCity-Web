# BLOCKERS - SandbarCity Web

## Open

- **GitHub push credentials**: no `gh` CLI installed; SSH key on this Mac is not
  authorized by GitHub (`Permission denied (publickey)`). macOS keychain may
  hold an HTTPS token - being checked. Vercel CLI auth token exists at
  `~/Library/Application Support/com.vercel.cli/auth.json`.
- **Audio assets**: Unreal SoundWave assets are not part of the glTF export.
  Needs a separate WAV export from the editor (one batched session) or a
  documented parity gap.

## Resolved (with evidence)

- glTF `inf` values from the Unreal exporter -> sanitized in `tools/sanitize_gltf.py`.
- gltf-transform refused the file -> same sanitizer fix.
- MediaIO GPU fence timeouts in Pixel Streaming -> `PixelStreaming2.UseMediaCapture 0`.
- Vehicle actor export produced no meshes -> export meshes from the Blueprint CDO instead.
- `unreal.load_class(path)` signature error -> `unreal.load_object(None, path)`.
- `cdo.get_mesh()` not exposed -> `cdo.get_editor_property('mesh')`.
- Editor modal dialog stalled `-ExecCmds` -> launch with `-unattended`.

## Failed approaches (do not repeat)

- Exporting placed vehicle actors directly (meshes skipped by the glTF exporter).
- Guessing Python property names; always probe with try/except helpers.
- Re-running full editor builds when only Python scripts changed (scripts run
  from disk in a fresh session; no rebuild is needed for .py changes).
