// Convert the city glTF's external PNG textures to WebP and rewrite the URIs.
// Run before tools/split_chunks.py so every chunk references the shared files.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'tools/export/city';
const quality = Number(process.argv[3] || 85);
const doc = JSON.parse(fs.readFileSync(path.join(dir, 'city.gltf'), 'utf8'));

let converted = 0, skipped = 0, bytesIn = 0, bytesOut = 0;
for (const img of doc.images || []) {
  const uri = img.uri;
  if (!uri || uri.startsWith('data:') || /\.webp$/i.test(uri)) { skipped++; continue; }
  const src = path.join(dir, uri);
  const dst = src.replace(/\.(png|jpg|jpeg|tga)$/i, '.webp');
  if (!fs.existsSync(dst)) {
    await sharp(src).webp({ quality, effort: 4 }).toFile(dst);
    converted++;
  }
  bytesIn += fs.statSync(src).size;
  bytesOut += fs.statSync(dst).size;
  img.uri = path.relative(dir, dst);
}
fs.writeFileSync(path.join(dir, 'city.gltf'), JSON.stringify(doc));
console.log(`textures: converted ${converted}, already webp/skipped ${skipped}, ${(bytesIn / 1e6).toFixed(1)} MB -> ${(bytesOut / 1e6).toFixed(1)} MB`);
