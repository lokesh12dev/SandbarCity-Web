"""Run inside the SandbarCity editor. Exports level metadata, characters, animations and vehicles.

Outputs (all under /Users/m.lokesh/Desktop/SandbarCity-Web/public/assets/):
  meta/level.json          player start, sun/sky/fog, traffic lane graph, pedestrian settings, parked cars
  characters/*.glb        skeletal meshes (player + pedestrian) and animation sequences
  vehicles/*.glb          one visual GLB per vehicle blueprint type
"""
import unreal, json, pathlib, traceback, time
from collections import Counter

ROOT = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/public/assets')
META = ROOT / 'meta'; META.mkdir(parents=True, exist_ok=True)
CHARS = ROOT / 'characters'; CHARS.mkdir(parents=True, exist_ok=True)
VEH = ROOT / 'vehicles'; VEH.mkdir(parents=True, exist_ok=True)
LOG = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export-meta.log')

def log(msg):
    with LOG.open('a') as f:
        f.write(str(msg) + '\n')
    unreal.log('[SandbarExport] ' + str(msg))

def v3(v):
    return [round(v.x, 1), round(v.y, 1), round(v.z, 1)]

def prop(obj, name, *alts, default=None):
    for n in (name,) + alts:
        try:
            return obj.get_editor_property(n)
        except Exception:
            continue
    log('property %s not found on %s' % (name, obj.get_class().get_name()))
    return default

def options(with_textures=True):
    o = unreal.GLTFExportOptions()
    o.set_editor_property('texture_image_format', unreal.GLTFTextureImageFormat.PNG)
    o.set_editor_property('export_uniform_scale', 1.0)
    return o

def export_object(obj, path, selected=None):
    sel = set(selected or [])
    fn = None
    for clsname in ('GLTFExporter', 'GLTFLevelExporter'):
        cls = getattr(unreal, clsname, None)
        if cls and hasattr(cls, 'export_to_gltf'):
            fn = getattr(cls, 'export_to_gltf')
            break
    if fn is None:
        log('no export_to_gltf available')
        return
    res = fn(obj, str(path), options(), sel)
    log('export %s -> %s : %r' % (path.name, 'ok' if path.exists() else 'missing', res))

try:
    log('=== start %s ===' % time.ctime())
    sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    world = sub.get_editor_world()
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actors = actor_sub.get_all_level_actors()

    meta = {'map': world.get_name(), 'units': 'cm', 'playerStart': None, 'lights': {}, 'lanes': [], 'trafficSpawners': [], 'pedestrianSpawner': None, 'parkedVehicles': [], 'navBounds': None}

    lanes = [a for a in actors if isinstance(a, unreal.CityTrafficLane)]
    lane_names = {a.get_name(): i for i, a in enumerate(lanes)}
    for a in lanes:
        spline = a.get_component_by_class(unreal.SplineComponent)
        pts = []
        if spline:
            for i in range(spline.get_number_of_spline_points()):
                p = spline.get_location_at_spline_point(i, unreal.SplineCoordinateSpace.WORLD)
                pts.append(v3(p))
        nl = prop(a, 'next_lanes', default=[])
        nxt = [lane_names.get(l.get_name(), -1) for l in (nl or [])]
        meta['lanes'].append({
            'name': a.get_name(), 'points': pts,
            'speedLimit': prop(a, 'speed_limit', default=1300.0),
            'freeFlow': bool(prop(a, 'b_free_flow', 'free_flow', default=False)),
            'highway': bool(prop(a, 'b_highway', 'highway', default=False)),
            'next': nxt,
        })

    for a in actors:
        cls = a.get_class().get_name()
        if isinstance(a, unreal.PlayerStart) and not meta['playerStart']:
            meta['playerStart'] = {'location': v3(a.get_actor_location()), 'rotation': [a.get_actor_rotation().pitch, a.get_actor_rotation().yaw, a.get_actor_rotation().roll]}
        elif isinstance(a, unreal.DirectionalLight):
            c = a.get_component_by_class(unreal.DirectionalLightComponent)
            r = a.get_actor_rotation()
            meta['lights']['sun'] = {'rotation': [r.pitch, r.yaw, r.roll], 'intensity': c.get_editor_property('intensity') if c else None,
                                     'color': [c.get_editor_property('light_color').r, c.get_editor_property('light_color').g, c.get_editor_property('light_color').b] if c else None}
        elif isinstance(a, unreal.SkyLight):
            c = a.get_component_by_class(unreal.SkyLightComponent)
            meta['lights']['sky'] = {'intensity': c.get_editor_property('intensity') if c else None,
                                     'color': [c.get_editor_property('light_color').r, c.get_editor_property('light_color').g, c.get_editor_property('light_color').b] if c else None}
        elif isinstance(a, unreal.ExponentialHeightFog):
            c = a.get_component_by_class(unreal.ExponentialHeightFogComponent)
            meta['lights']['fog'] = {'density': c.get_editor_property('fog_density') if c else None,
                                     'inscattering': [c.get_editor_property('fog_inscattering_luminance').r, c.get_editor_property('fog_inscattering_luminance').g, c.get_editor_property('fog_inscattering_luminance').b] if c else None}
        elif isinstance(a, unreal.CityTrafficSpawner):
            meta['trafficSpawners'].append(v3(a.get_actor_location()))
        elif isinstance(a, unreal.CityPedestrianSpawner) and not meta['pedestrianSpawner']:
            meta['pedestrianSpawner'] = {
                'location': v3(a.get_actor_location()),
                'numPedestrians': prop(a, 'num_pedestrians', default=40),
                'roadCenters': list(prop(a, 'road_centers', default=[])),
                'sidewalkOffset': prop(a, 'sidewalk_offset', default=1270.0),
                'sidewalkZ': prop(a, 'sidewalk_z', default=15.0),
                'lineJitter': prop(a, 'line_jitter', default=50.0),
            }
        elif isinstance(a, unreal.NavMeshBoundsVolume):
            meta['navBounds'] = {'location': v3(a.get_actor_location()), 'extent': v3(a.get_actor_bounds(False)[1])}
        if cls.startswith('BP_Clean_') and not cls.startswith('BP_CleanPlayer'):
            meta['parkedVehicles'].append({'class': cls, 'location': v3(a.get_actor_location()), 'rotation': [a.get_actor_rotation().pitch, a.get_actor_rotation().yaw, a.get_actor_rotation().roll]})

    (META / 'level.json').write_text(json.dumps(meta, indent=1))
    log('level.json written: %d lanes, %d parked vehicles, playerStart=%s' % (len(meta['lanes']), len(meta['parkedVehicles']), meta['playerStart']))

    # ---- characters + animations -------------------------------------------
    assets = {
        'manny': '/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple',
        'quinn': '/Game/Characters/Mannequins/Meshes/SKM_Quinn_Simple',
        'idle': '/Game/Characters/Mannequins/Anims/Unarmed/MM_Idle',
        'walk': '/Game/Characters/Mannequins/Anims/Unarmed/Walk/MF_Unarmed_Walk_Fwd',
        'jog': '/Game/Characters/Mannequins/Anims/Unarmed/Jog/MF_Unarmed_Jog_Fwd',
        'jump': '/Game/Characters/Mannequins/Anims/Unarmed/Jump/MM_Jump',
        'fall': '/Game/Characters/Mannequins/Anims/Unarmed/Jump/MM_Fall_Loop',
        'land': '/Game/Characters/Mannequins/Anims/Unarmed/Jump/MM_Land',
    }
    for name, path in assets.items():
        try:
            obj = unreal.load_asset(path)
            if not obj:
                log('MISSING asset ' + path); continue
            export_object(obj, CHARS / (name + '.glb'))
        except Exception:
            log('EXCEPTION exporting %s:\n%s' % (path, traceback.format_exc()))

    # ---- vehicles: one placed actor per blueprint type ----------------------
    seen = set()
    for a in actors:
        cls = a.get_class().get_name()
        if not cls.startswith('BP_Clean_') or cls.startswith('BP_CleanPlayer') or cls in seen:
            continue
        seen.add(cls)
        try:
            export_object(world, VEH / (cls + '.glb'), selected=[a])
        except Exception:
            log('EXCEPTION exporting vehicle %s:\n%s' % (cls, traceback.format_exc()))
    log('=== done ===')
except Exception:
    log('EXCEPTION:\n' + traceback.format_exc())
