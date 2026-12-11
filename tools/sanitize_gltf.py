"""Sanitize non-finite numbers (inf / NaN) that Unreal's glTF exporter can emit.

Python's json module accepts Infinity/-Infinity/NaN on load; the glTF spec does
not. Replace them with finite defaults and write strict JSON back out.
"""
import json, math, re, sys, pathlib

src = pathlib.Path(sys.argv[1])
text = src.read_text()
text = re.sub(r'("ior"\s*:\s*)-?inf', r'\g<1>1.5', text)
text = re.sub(r'(?<![\w."])-inf(?![\w"])', '-1.0', text)
text = re.sub(r'(?<![\w."])inf(?![\w"])', '1.0', text)
text = re.sub(r'(?<![\w."])nan(?![\w"])', '0.0', text)
data = json.loads(text)
fixed = 0

def clean(v, key=None):
    global fixed
    if isinstance(v, float) and not math.isfinite(v):
        fixed += 1
        if key == 'ior':
            return 1.5
        if key in ('metallicFactor', 'roughnessFactor'):
            return 1.0 if key == 'metallicFactor' else 0.5
        if key in ('strength', 'emissiveStrength'):
            return 1.0
        return 0.0
    if isinstance(v, dict):
        return {k: clean(x, k) for k, x in v.items()}
    if isinstance(v, list):
        return [clean(x, key) for x in v]
    return v

data = clean(data)
out = src.with_suffix('.sanitized.gltf')
out.write_text(json.dumps(data, separators=(',', ':')))
print(f'replaced {fixed} non-finite values -> {out}')
