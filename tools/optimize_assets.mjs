// Optimize the exported city chunks and character/vehicle GLBs:
// prune unused data, dedupe accessors/textures, meshopt-compress geometry.
// The source files are regenerable with tools/split_chunks.py, so chunks are
// rewritten in place; GLBs are written to <name>.opt.glb.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, meshopt, quantize, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});

async function optimize(input, output, { quant = true, textures = false } = {}) {
  const doc = await io.read(input);
  const transforms = [dedup(), prune()];
  if (textures) transforms.push(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 85, resize: [1024, 1024] }));
  if (quant) transforms.push(quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD|COLOR|WEIGHTS|JOINTS)/ }));
  transforms.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await doc.transform(...transforms);
  await io.write(output, doc);
  const before = fs.statSync(input).size;
  const after = fs.statSync(output).size;
  return { before, after };
}

const chunkDir = 'tools/export/city/chunks';
const files = fs.readdirSync(chunkDir).filter((f) => f.endsWith('.gltf'));
let totalBefore = 0, totalAfter = 0;
const t0 = Date.now();
for (const f of files) {
  const src = path.join(chunkDir, f);
  const tmp = src + '.tmp';
  const { before, after } = await optimize(src, tmp);
  fs.renameSync(tmp, src);
  totalBefore += before; totalAfter += after;
}
console.log(`chunks: ${files.length} files ${(totalBefore / 1e6).toFixed(1)} MB -> ${(totalAfter / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

for (const glb of process.argv.slice(2)) {
  const out = glb.replace(/\.glb$/, '.opt.glb');
  const { before, after } = await optimize(glb, out, { textures: true });
  console.log(`${glb}: ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB`);
}
