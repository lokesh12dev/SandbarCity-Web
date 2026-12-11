"""Split the exported city glTF into spatial chunks for progressive streaming.

Input : a single glTF 2.0 document with external .bin buffer and external texture images.
Output: chunks/chunk_<x>_<z>.gltf, each with its own .bin containing only the
        buffer views it uses. Texture images stay in the shared source folder
        and are referenced with relative URIs (deduplicated by file name).
        chunks/manifest.json lists chunk bounds and node counts.

Every mesh node is assigned to exactly one chunk by the centre of its world
bounding box. Nodes whose bounds are very large (roads, ground) go to the
"base" chunk which clients always keep loaded.
"""
import json, math, struct, sys, pathlib
from collections import defaultdict

SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'tools/export/city/city.gltf')
OUT = SRC.parent / 'chunks'
CELL = float(sys.argv[2]) if len(sys.argv) > 2 else 20000.0  # cm (200 m)
BIG = float(sys.argv[3]) if len(sys.argv) > 3 else 60000.0    # cm; nodes bigger than this go to base

OUT.mkdir(parents=True, exist_ok=True)

doc = json.loads(SRC.read_text())
bin_path = SRC.parent / doc['buffers'][0]['uri']
BIN = bin_path.read_bytes()

# ---- resolve world transforms from the scene graph -------------------------
def mat_mul(a, b):
    r = [0.0] * 16
    for i in range(4):
        for j in range(4):
            r[i * 4 + j] = sum(a[i * 4 + k] * b[k * 4 + j] for k in range(4))
    return r

def local_matrix(n):
    if 'matrix' in n:
        m = n['matrix']  # column major per glTF
        # convert to row-major
        return [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]
    t = n.get('translation', [0, 0, 0])
    r = n.get('rotation', [0, 0, 0, 1])
    s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    rm = [
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
    ]
    sm = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1]
    tm = [1, 0, 0, t[0], 0, 1, 0, t[1], 0, 0, 1, t[2], 0, 0, 0, 1]
    return mat_mul(tm, mat_mul(rm, sm))

def xform(m, p):
    x, y, z = p
    return [
        m[0] * x + m[1] * y + m[2] * z + m[3],
        m[4] * x + m[5] * y + m[6] * z + m[7],
        m[8] * x + m[9] * y + m[10] * z + m[11],
    ]

world_of = {}   # node index -> world matrix
mesh_nodes = []  # (node index, mesh index)
def walk(idx, parent):
    n = doc['nodes'][idx]
    m = mat_mul(parent, local_matrix(n))
    world_of[idx] = m
    if 'mesh' in n:
        mesh_nodes.append((idx, n['mesh']))
    for c in n.get('children', []):
        walk(c, m)

I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
for sc in doc.get('scenes', []):
    for r in sc.get('nodes', []):
        walk(r, I)
for i, n in enumerate(doc['nodes']):
    if i not in world_of:
        walk(i, I)

# ---- node bounds (from POSITION accessor min/max) --------------------------
acc = doc['accessors']
def node_bounds(mesh_index, world):
    lo = [1e30] * 3
    hi = [-1e30] * 3
    for prim in doc['meshes'][mesh_index]['primitives']:
        a = acc[prim['attributes']['POSITION']]
        mn, mx = a.get('min'), a.get('max')
        if not mn or not mx:
            continue
        for cx in (mn[0], mx[0]):
            for cy in (mn[1], mx[1]):
                for cz in (mn[2], mx[2]):
                    p = xform(world, (cx, cy, cz))
                    for k in range(3):
                        lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k])
    return lo, hi

# ---- assign nodes to chunks ------------------------------------------------
chunk_nodes = defaultdict(list)   # (cx, cz) or 'base' -> [(node_idx, mesh_idx)]
chunk_bounds = {}
for ni, mi in mesh_nodes:
    lo, hi = node_bounds(mi, world_of[ni])
    size = math.dist(lo, hi) if lo[0] < 1e29 else 0
    cxz = world_of[ni][3], world_of[ni][11]
    if size > BIG:
        key = 'base'
    else:
        key = (math.floor(cxz[0] / CELL), math.floor(cxz[1] / CELL))
    chunk_nodes[key].append((ni, mi))
    b = chunk_bounds.setdefault(key, [[1e30] * 3, [-1e30] * 3])
    for k in range(3):
        b[0][k] = min(b[0][k], lo[k]); b[1][k] = max(b[1][k], hi[k])

print('chunks:', len(chunk_nodes), 'base nodes:', len(chunk_nodes.get('base', [])))
for k in sorted(chunk_nodes, key=lambda x: str(x)):
    print(' ', k, len(chunk_nodes[k]))


# ---- decimated collision mesh per chunk -------------------------------------
import struct as _struct
COMP = {5120:('b',1),5121:('B',1),5122:('h',2),5123:('H',2),5125:('I',4),5126:('f',4)}
NCOMP = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}

def read_accessor(ai):
    a = doc['accessors'][ai]
    bv = doc['bufferViews'][a['bufferView']]
    fmt, size = COMP[a['componentType']]
    n = NCOMP[a['type']]
    stride = bv.get('byteStride', size * n)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    out = []
    for i in range(a['count']):
        o = off + i * stride
        vals = _struct.unpack_from('<' + fmt * n, BIN, o)
        out.append(vals[0] if n == 1 else vals)
    return out

def write_collision(key_name, entries, grid_cm=40.0, min_size_cm=250.0):
    cells = {}
    verts = []
    tris = []
    for ni, mi in entries:
        M = world_of[ni]
        for prim in doc['meshes'][mi]['primitives']:
            pos = read_accessor(prim['attributes']['POSITION'])
            idx = read_accessor(prim['indices']) if 'indices' in prim else list(range(len(pos)))
            world_pts = [xform(M, p) for p in pos]
            lo = [min(q[k] for q in world_pts) for k in range(3)]
            hi = [max(q[k] for q in world_pts) for k in range(3)]
            if math.dist(lo, hi) < min_size_cm:
                continue
            mapped = []
            for wp in world_pts:
                cell = (round(wp[0]/grid_cm), round(wp[1]/grid_cm), round(wp[2]/grid_cm))
                vi = cells.get(cell)
                if vi is None:
                    vi = len(verts)
                    cells[cell] = vi
                    verts.append((cell[0]*grid_cm, cell[1]*grid_cm, cell[2]*grid_cm))
                mapped.append(vi)
            for t in range(0, len(idx)-2, 3):
                ia, ib, ic = idx[t], idx[t+1], idx[t+2]
                if ia >= len(mapped) or ib >= len(mapped) or ic >= len(mapped):
                    continue
                a, b, c = mapped[ia], mapped[ib], mapped[ic]
                if a == b or b == c or a == c:
                    continue
                tris.append((a, b, c))
    out = bytearray()
    out += _struct.pack('<II', len(verts), len(tris)*3)
    for v in verts:
        out += _struct.pack('<fff', *v)
    for t in tris:
        out += _struct.pack('<III', *t)
    (OUT / ('collision_' + key_name + '.bin')).write_bytes(bytes(out))
    return len(verts), len(tris)

# ---- write chunks ----------------------------------------------------------
manifest = {'cellSizeCm': CELL, 'source': SRC.name, 'chunks': []}

def chunk_name(key):
    return 'base' if key == 'base' else f'chunk_{key[0]}_{key[1]}'

for key, entries in chunk_nodes.items():
    used_bv = set()
    acc_map = {}
    mesh_map = {}
    mat_map = {}
    tex_map = {}
    img_map = {}
    sampler_map = {}
    nodes_out = []

    def copy_accessor(ai):
        if ai in acc_map:
            return acc_map[ai]
        a = dict(acc[ai])
        if 'bufferView' in a:
            used_bv.add(a['bufferView'])
        a.pop('name', None)
        acc_map[ai] = len(acc_map)
        new_acc.append(a)
        return acc_map[ai]

    new_acc = []
    new_meshes = []
    new_mats = []
    new_texs = []
    new_imgs = []
    new_samplers = []

    def copy_material(mi):
        if mi in mat_map:
            return mat_map[mi]
        m = json.loads(json.dumps(doc['materials'][mi]))
        for slot in ('pbrMetallicRoughness', 'normalTexture', 'occlusionTexture', 'emissiveTexture'):
            tex = m.get(slot if slot != 'pbrMetallicRoughness' else 'baseColorTexture')
            if slot == 'pbrMetallicRoughness':
                for tkey in ('baseColorTexture', 'metallicRoughnessTexture'):
                    if tkey in m['pbrMetallicRoughness']:
                        m['pbrMetallicRoughness'][tkey]['index'] = copy_texture(m['pbrMetallicRoughness'][tkey]['index'])
            elif 'index' in m.get(slot, {}):
                m[slot]['index'] = copy_texture(m[slot]['index'])
        for ext in m.get('extensions', {}).values():
            if isinstance(ext, dict) and 'index' in ext:
                pass
        mat_map[mi] = len(new_mats)
        new_mats.append(m)
        return mat_map[mi]

    def copy_texture(ti):
        if ti in tex_map:
            return tex_map[ti]
        t = dict(doc['textures'][ti])
        if 'source' in t:
            t['source'] = copy_image(t['source'])
        if 'sampler' in t:
            if t['sampler'] not in sampler_map:
                sampler_map[t['sampler']] = len(new_samplers)
                new_samplers.append(doc['samplers'][t['sampler']])
            t['sampler'] = sampler_map[t['sampler']]
        tex_map[ti] = len(new_texs)
        new_texs.append(t)
        return tex_map[ti]

    def copy_image(ii):
        if ii in img_map:
            return img_map[ii]
        im = dict(doc['images'][ii])
        uri = im.get('uri')
        if uri and not uri.startswith('data:'):
            im['uri'] = '../' + uri
        img_map[ii] = len(new_imgs)
        new_imgs.append(im)
        return img_map[ii]

    def copy_mesh(mi):
        if mi in mesh_map:
            return mesh_map[mi]
        m = {'primitives': [], 'name': doc['meshes'][mi].get('name', 'mesh')}
        for prim in doc['meshes'][mi]['primitives']:
            p = {'attributes': {k: copy_accessor(v) for k, v in prim['attributes'].items()}}
            if 'indices' in prim:
                p['indices'] = copy_accessor(prim['indices'])
            if 'material' in prim:
                p['material'] = copy_material(prim['material'])
            if 'mode' in prim:
                p['mode'] = prim['mode']
            m['primitives'].append(p)
        mesh_map[mi] = len(new_meshes)
        new_meshes.append(m)
        return mesh_map[mi]

    for ni, mi in entries:
        n = doc['nodes'][ni]
        out = {'name': n.get('name', 'node'), 'mesh': copy_mesh(mi)}
        for k in ('translation', 'rotation', 'scale', 'matrix'):
            if k in n:
                out[k] = n[k]
        nodes_out.append(out)

    # copy buffer views into a fresh bin
    bv_map = {}
    bin_out = bytearray()
    new_bvs = []
    for bvi in sorted(used_bv):
        bv = doc['bufferViews'][bvi]
        off, ln = bv.get('byteOffset', 0), bv['byteLength']
        while len(bin_out) % 4:
            bin_out.append(0)
        new_bvs.append({'buffer': 0, 'byteOffset': len(bin_out), 'byteLength': ln, **({'byteStride': bv['byteStride']} if 'byteStride' in bv else {})})
        bv_map[bvi] = len(new_bvs) - 1
        bin_out += BIN[off:off + ln]
    for a in new_acc:
        if 'bufferView' in a:
            a['bufferView'] = bv_map[a['bufferView']]

    name = chunk_name(key)
    nv, nt = write_collision(name, entries)
    manifest.setdefault('collision', {})[name] = {'vertices': nv, 'triangles': nt}
    bin_name = name + '.bin'
    (OUT / bin_name).write_bytes(bytes(bin_out))
    gltf = {
        'asset': {'version': '2.0', 'generator': 'SandbarCity chunk splitter'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes_out))), 'name': name}],
        'nodes': nodes_out,
        'meshes': new_meshes,
        'accessors': new_acc,
        'bufferViews': new_bvs,
        'buffers': [{'uri': bin_name, 'byteLength': len(bin_out)}],
    }
    if new_mats:
        gltf['materials'] = new_mats
    if new_texs:
        gltf['textures'] = new_texs
    if new_imgs:
        gltf['images'] = new_imgs
    if new_samplers:
        gltf['samplers'] = new_samplers
    if doc.get('extensionsUsed'):
        gltf['extensionsUsed'] = doc['extensionsUsed']
    (OUT / (name + '.gltf')).write_text(json.dumps(gltf, separators=(',', ':')))

    b = chunk_bounds[key]
    manifest['chunks'].append({
        'file': name + '.gltf',
        'key': 'base' if key == 'base' else f'{key[0]}_{key[1]}',
        'count': len(nodes_out),
        'min': [round(v, 1) for v in b[0]],
        'max': [round(v, 1) for v in b[1]],
        'bytes': len(bin_out),
    })

manifest['chunks'].sort(key=lambda c: c['key'])
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=1))
print('done')
