"""Run inside the SandbarCity editor. Exports the whole city environment to glTF.

Environment = every StaticMeshActor in the level (buildings, roads, props...).
Dynamic actors (vehicles, pedestrians, player) are exported separately from
their blueprints. Lights are re-created in the browser.
"""
import unreal, traceback, pathlib, time

OUT = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export/city')
OUT.mkdir(parents=True, exist_ok=True)
LOG = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export-city.log')

def log(msg):
    with LOG.open('a') as f:
        f.write(str(msg) + '\n')
    unreal.log('[SandbarExport] ' + str(msg))

try:
    log('=== start %s ===' % time.ctime())
    sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    world = sub.get_editor_world()
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actors = actor_sub.get_all_level_actors()

    sel = set(a for a in actors if isinstance(a, unreal.StaticMeshActor))
    log('exporting %d static mesh actors' % len(sel))

    opts = unreal.GLTFExportOptions()
    opts.set_editor_property('texture_image_format', unreal.GLTFTextureImageFormat.PNG)
    opts.set_editor_property('export_uniform_scale', 1.0)

    path = str(OUT / 'city.gltf')
    t0 = time.time()
    result = unreal.GLTFLevelExporter.export_to_gltf(world, path, opts, sel)
    log('export finished in %.1fs: %r' % (time.time() - t0, result))
    for f in sorted(OUT.rglob('*')):
        if f.is_file():
            log('  %12d  %s' % (f.stat().st_size, f.relative_to(OUT)))
except Exception:
    log('EXCEPTION:\n' + traceback.format_exc())
