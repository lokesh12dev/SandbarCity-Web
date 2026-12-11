"""Run inside the SandbarCity editor (PythonScriptPlugin).

Exports a small set of actors from the open level to a test GLB so we can
validate the glTF export pipeline before exporting the whole city.
Logs everything to /Users/m.lokesh/Desktop/SandbarCity-Web/tools/export-test.log
"""
import unreal, traceback, pathlib

OUT = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export')
OUT.mkdir(parents=True, exist_ok=True)
LOG = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export-test.log')

def log(msg):
    with LOG.open('a') as f:
        f.write(str(msg) + '\n')
    unreal.log('[SandbarExport] ' + str(msg))

try:
    sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    world = sub.get_editor_world()
    log('world: ' + world.get_path_name())

    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actors = actor_sub.get_all_level_actors()
    log('total actors: %d' % len(actors))

    from collections import Counter
    counts = Counter(a.get_class().get_name() for a in actors)
    for cls, n in counts.most_common(40):
        log('  %6d  %s' % (n, cls))

    # pick a handful of static mesh actors near the centre as a smoke test
    picks = [a for a in actors if isinstance(a, unreal.StaticMeshActor)][:8]
    sel = set(picks)
    log('selected %d static mesh actors' % len(sel))

    opts = unreal.GLTFExportOptions()
    try:
        opts.set_editor_property('texture_image_format', unreal.GLTFTextureImageFormat.PNG)
    except Exception as e:
        log('option set failed: %r' % e)
    try:
        opts.set_editor_property('export_uniform_scale', 1.0)
    except Exception as e:
        log('scale option failed: %r' % e)

    path = str(OUT / 'test.glb')
    fn = None
    for clsname in ('GLTFLevelExporter', 'GLTFExporter'):
        cls = getattr(unreal, clsname, None)
        if cls and hasattr(cls, 'export_to_gltf'):
            fn = getattr(cls, 'export_to_gltf')
            log('using exporter: ' + clsname)
            break
    if fn is None:
        log('ERROR: no export_to_gltf found on unreal.GLTFExporter/GLTFLevelExporter')
    else:
        result = fn(world, path, opts, sel)
        log('export result: %r' % (result,))
        p = pathlib.Path(path)
        log('file exists: %s size: %s' % (p.exists(), p.stat().st_size if p.exists() else 0))
except Exception:
    log('EXCEPTION:\n' + traceback.format_exc())
