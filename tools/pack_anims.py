"""Merge the separately exported animation GLBs into one character GLB.

The Unreal glTF exporter writes one file per animation, each carrying a full
copy of the mesh and its textures. This script keeps the base mesh document and
appends only the animation data (channels, samplers, accessors, buffer bytes)
from the other files, remapping nodes by name.

Usage: python3 pack_anims.py <base.glb> <out.glb> <anim1.glb> <anim2.glb> ...
"""
import json, struct, sys, pathlib

def read_glb(path):
    d = pathlib.Path(path).read_bytes()
    magic, ver, length = struct.unpack_from('<III', d, 0)
    assert magic == 0x46546C67, path
    off = 12
    js = bn = None
    while off < length:
        clen, ctype = struct.unpack_from('<II', d, off)
        data = d[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(data)
        elif ctype == 0x004E4942:
            bn = data
        off += 8 + clen
    return js, bn

def write_glb(path, js, bn):
    jb = json.dumps(js, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = bn + b'\x00' * ((4 - len(bn) % 4) % 4)
    total = 12 + 8 + len(jb) + (8 + len(bb) if bb else 0)
    out = bytearray()
    out += struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb
    if bb:
        out += struct.pack('<II', len(bb), 0x004E4942) + bb
    pathlib.Path(path).write_bytes(out)

base, out = sys.argv[1], sys.argv[2]
anims = sys.argv[3:]
js, bn = read_glb(base)
js = json.loads(json.dumps(js))
bn = bytearray(bn)
js.setdefault('animations', [])
node_by_name = {n.get('name', f'node{i}'): i for i, n in enumerate(js['nodes'])}

for af in anims:
    ajs, abn = read_glb(af)
    a_node_by_name = {n.get('name', f'node{i}'): i for i, n in enumerate(ajs['nodes'])}
    name = pathlib.Path(af).stem
    for anim in ajs.get('animations', []):
        new_anim = {'name': name, 'channels': [], 'samplers': []}
        sampler_map = {}
        for si, sampler in enumerate(anim['samplers']):
            new_s = {}
            for key in ('input', 'output'):
                acc = dict(ajs['accessors'][sampler[key]])
                bv = dict(ajs['bufferViews'][acc['bufferView']])
                off = bv.get('byteOffset', 0)
                ln = bv['byteLength']
                while len(bn) % 4:
                    bn.append(0)
                new_bv = {'buffer': 0, 'byteOffset': len(bn), 'byteLength': ln}
                if 'byteStride' in bv:
                    new_bv['byteStride'] = bv['byteStride']
                bn += abn[off:off + ln]
                js['bufferViews'].append(new_bv)
                acc['bufferView'] = len(js['bufferViews']) - 1
                acc.pop('name', None)
                js['accessors'].append(acc)
                new_s[key] = len(js['accessors']) - 1
            new_anim['samplers'].append(new_s)
            sampler_map[si] = len(new_anim['samplers']) - 1
        for ch in anim['channels']:
            tgt = ch['target']
            node_name = ajs['nodes'][tgt['node']].get('name')
            if node_name not in node_by_name:
                continue
            new_anim['channels'].append({'sampler': sampler_map[ch['sampler']], 'target': {'node': node_by_name[node_name], 'path': tgt['path']}})
        if new_anim['channels']:
            js['animations'].append(new_anim)
            print(f'appended {name}: {len(new_anim["channels"])} channels')

js['buffers'][0]['byteLength'] = len(bn)
write_glb(out, js, bytes(bn))
print('wrote', out, pathlib.Path(out).stat().st_size)
