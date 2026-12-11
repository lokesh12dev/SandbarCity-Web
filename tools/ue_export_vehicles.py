"""Run inside the editor (-unattended). Exports vehicle meshes and character configuration.

  public/assets/vehicles/meshes/*.glb    body / wheel / chassis meshes
  public/assets/vehicles/vehicles.json   per vehicle class: meshes, wheel layout
  public/assets/characters/characters.json  player + pedestrian mesh/anim mapping
"""
import unreal, json, pathlib, traceback

ROOT = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/public/assets')
VM = ROOT / 'vehicles/meshes'; VM.mkdir(parents=True, exist_ok=True)
CM = ROOT / 'characters/meshes'; CM.mkdir(parents=True, exist_ok=True)
LOG = pathlib.Path('/Users/m.lokesh/Desktop/SandbarCity-Web/tools/export-vehicles.log')

def log(msg):
    with LOG.open('a') as f:
        f.write(str(msg) + '\n')
    unreal.log('[SandbarExport] ' + str(msg))

def v3(v):
    return [round(v.x, 1), round(v.y, 1), round(v.z, 1)]

def prop(obj, name, default=None):
    try:
        return obj.get_editor_property(name)
    except Exception:
        return default

def export_asset(path, folder, name=None):
    obj = unreal.load_asset(path) if path else None
    if not obj:
        log('missing asset ' + str(path))
        return None
    out = folder / ((name or obj.get_name()) + '.glb')
    if out.exists():
        return out.name
    opts = unreal.GLTFExportOptions()
    opts.set_editor_property('texture_image_format', unreal.GLTFTextureImageFormat.PNG)
    opts.set_editor_property('export_uniform_scale', 1.0)
    unreal.GLTFExporter.export_to_gltf(obj, str(out), opts, set())
    log('exported %s -> %s' % (path, out.name))
    return out.name

try:
    vehicles = {}
    classes = ['BP_CleanCar', 'BP_Clean_E30', 'BP_Clean_Evoque', 'BP_Clean_930', 'BP_Clean_Fairheaven',
               'BP_Clean_Negotiator', 'BP_Clean_RangeRover', 'BP_Clean_Taxi']
    for cname in classes:
        cls = unreal.load_object(None, '/Game/Clean/Vehicles/%s.%s_C' % (cname, cname))
        if not cls:
            log('class missing ' + cname); continue
        cdo = unreal.get_default_object(cls)
        body = prop(cdo, 'body_mesh')
        wheels = prop(cdo, 'wheel_meshes') or []
        centres = prop(cdo, 'wheel_centres') or []
        radii = prop(cdo, 'wheel_radii') or []
        entry = {
            'class': cname,
            'body': export_asset(body.get_path_name().split('.')[0] if body else None, VM),
            'wheels': [export_asset(w.get_path_name().split('.')[0], VM) for w in wheels],
            'wheelCentres': [v3(c) for c in centres],
            'wheelRadii': list(radii),
            'wheelVisualRadius': prop(cdo, 'wheel_visual_radius', 0),
            'bodyComponent': str(prop(cdo, 'body_component_name', 'VisualBody')),
        }
        try:
            mc = cdo.get_editor_property('mesh')
            sk = mc.get_skeletal_mesh_asset() if mc else None
            entry['chassis'] = export_asset(sk.get_path_name().split('.')[0], VM) if sk else None
        except Exception:
            entry['chassis'] = None
            log('chassis export failed for %s: %s' % (cname, traceback.format_exc().splitlines()[-1]))
        vehicles[cname] = entry
        log('%s -> body=%s wheels=%s' % (cname, entry['body'], entry['wheels']))
    (ROOT / 'vehicles/vehicles.json').write_text(json.dumps(vehicles, indent=1))

    chars = {'player': {}, 'pedestrian': {}}
    pcls = unreal.load_object(None, '/Game/Clean/Player/BP_CleanPlayer.BP_CleanPlayer_C')
    if pcls:
        pcdo = unreal.get_default_object(pcls)
        mc = pcdo.get_editor_property('mesh')
        sk = mc.get_skeletal_mesh_asset() if mc else None
        chars['player'] = {
            'mesh': export_asset(sk.get_path_name().split('.')[0], CM) if sk else None,
            'meshPath': sk.get_path_name() if sk else None,
            'capsuleRadius': pcdo.get_editor_property('capsule_component').get_editor_property('capsule_radius'),
            'capsuleHalfHeight': pcdo.get_editor_property('capsule_component').get_editor_property('capsule_half_height'),
            'walkSpeed': pcdo.get_editor_property('character_movement').get_editor_property('max_walk_speed'),
        }
        log('player: %r' % chars['player'])

    pedcls = unreal.load_object(None, '/Game/City/Pedestrians/BP_Pedestrian.BP_Pedestrian_C')
    if pedcls:
        ecdo = unreal.get_default_object(pedcls)
        variants = prop(ecdo, 'mesh_variants') or []
        chars['pedestrian'] = {
            'meshVariants': [v.get_path_name() for v in variants if v],
            'walkSpeedMin': prop(ecdo, 'walk_speed_min', 110),
            'walkSpeedMax': prop(ecdo, 'walk_speed_max', 165),
        }
        log('pedestrian: %d mesh variants' % len(variants))
    (ROOT / 'characters/characters.json').write_text(json.dumps(chars, indent=1))
    log('done')
except Exception:
    log('EXCEPTION:\n' + traceback.format_exc())
