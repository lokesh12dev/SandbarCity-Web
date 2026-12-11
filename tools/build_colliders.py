"""Build a collider manifest from the exported city glTF.

Each mesh node becomes an oriented box (centre in metres, half extents, yaw),
taken from its mesh bounds and world transform. Rapier turns these into static
cuboid colliders, which is cheap and robust for an urban scene.
"""
import json, math, pathlib, sys

SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'tools/export/city/city.gltf')
OUT = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'public/assets/meta/colliders.json')
SCALE = 0.01

doc = json.loads(SRC.read_text())

def mat_mul(a, b):
    r = [0.0] * 16
    for i in range(4):
        for j in range(4):
            r[i * 4 + j] = sum(a[i * 4 + k] * b[k * 4 + j] for k in range(4))
    return r

def local_matrix(n):
    if 'matrix' in n:
        m = n['matrix']
        return [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]
    t = n.get('translation', [0, 0, 0]); r = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    rm = [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w), 0, 2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w), 0, 2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y), 0, 0, 0, 0, 1]
    sm = [s[0],0,0,0, 0,s[1],0,0, 0,0,s[2],0, 0,0,0,1]
    tm = [1,0,0,t[0], 0,1,0,t[1], 0,0,1,t[2], 0,0,0,1]
    return mat_mul(tm, mat_mul(rm, sm))

def xform(m, p):
    x, y, z = p
    return [m[0]*x+m[1]*y+m[2]*z+m[3], m[4]*x+m[5]*y+m[6]*z+m[7], m[8]*x+m[9]*y+m[10]*z+m[11]]

acc = doc['accessors']
boxes = []
kinds = {'solid':0,'groundPlate':0,'skippedLarge':0}
def walk(idx, parent):
    n = doc['nodes'][idx]
    m = mat_mul(parent, local_matrix(n))
    if 'mesh' in n:
        for prim in doc['meshes'][n['mesh']]['primitives']:
          a = acc[prim['attributes']['POSITION']]
          mn, mx = a.get('min'), a.get('max')
          if not mn or not mx: continue
          lo = [1e30]*3; hi = [-1e30]*3
          for cx in (mn[0], mx[0]):
            for cy in (mn[1], mx[1]):
              for cz in (mn[2], mx[2]):
                p = xform(m, (cx, cy, cz))
                for k in range(3):
                    lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k])
          if lo[0] < 1e29:
            cx = (lo[0]+hi[0])/2; cy = (lo[1]+hi[1])/2; cz = (lo[2]+hi[2])/2
            hx = (hi[0]-lo[0])/2; hy = (hi[1]-lo[1])/2; hz = (hi[2]-lo[2])/2
            # yaw from the node transform
            yaw = math.atan2(m[2], m[0])
            cx, cy, cz = cx*SCALE, cy*SCALE, cz*SCALE
            hx, hy, hz = max(hx,0.01)*SCALE, max(hy,0.01)*SCALE, max(hz,0.01)*SCALE
            area = 4*hx*hz
            height = 2*hy
            if area > 400 and height < 2:
                # big flat ground-like actor: keep only a thin walkable slab at its top surface
                top = cy + hy
                boxes.append([round(cx,2), round(top-0.15,2), round(cz,2), round(hx,2), 0.15, round(hz,2), round(yaw,3)])
                kinds['groundPlate'] += 1
            elif area > 1000 and height < 20:
                # elevated highway decks, sign gantries: their bounding box would wall off the city
                kinds['skippedLarge'] += 1
            else:
                boxes.append([round(cx,2), round(cy,2), round(cz,2), round(hx,2), round(hy,2), round(hz,2), round(yaw,3)])
                kinds['solid'] += 1
    for c in n.get('children', []):
        walk(c, m)

I = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]
for sc in doc.get('scenes', []):
    for r in sc.get('nodes', []):
        walk(r, I)

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({'count': len(boxes), 'boxes': boxes}, separators=(',', ':')))
print('wrote', len(boxes), 'boxes to', OUT, OUT.stat().st_size, 'bytes', kinds)
