import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ChunkEntry {
  file: string;
  key: string;
  count: number;
  min: [number, number, number];
  max: [number, number, number];
  bytes: number;
}

export interface ChunkManifest {
  cellSizeCm: number;
  chunks: ChunkEntry[];
}

export interface LoadedChunk {
  entry: ChunkEntry;
  object: THREE.Group;
  center: THREE.Vector3;
  radius: number;
}

/**
 * Loads the city as spatial chunks, merging the many small Unreal actors of a
 * chunk into one mesh per material so a chunk costs a handful of draw calls.
 * Chunks outside the view radius are unloaded to keep GPU memory bounded.
 */
export class CityChunks {
  readonly root = new THREE.Group();
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private manifest!: ChunkManifest;
  private loaded = new Map<string, LoadedChunk>();
  private loading = new Set<string>();
  private cellSize = 0;
  private scale = 0.01;
  private materialCache = new Map<string, THREE.Material>();
  /** called once per chunk with exact world-space collision geometry (positions + indices) */
  onChunkLoaded?: (key: string, vertices: Float32Array, indices: Uint32Array) => void;
  onChunkUnloaded?: (key: string) => void;

  /** Reuse one material/texture set across chunks: repeated loads would otherwise upload every texture again. */
  private sharedMaterial(mat: THREE.Material): THREE.Material {
    const anyMat = mat as THREE.MeshStandardMaterial;
    const texKey = (t?: THREE.Texture | null) => (t && t.source && (t.source.data as HTMLImageElement)?.src) || '';
    const key = [
      mat.name, anyMat.map ? texKey(anyMat.map) : '', anyMat.normalMap ? texKey(anyMat.normalMap) : '',
      anyMat.roughnessMap ? texKey(anyMat.roughnessMap) : '', anyMat.metalnessMap ? texKey(anyMat.metalnessMap) : '',
      anyMat.emissiveMap ? texKey(anyMat.emissiveMap) : '', anyMat.aoMap ? texKey(anyMat.aoMap) : '',
      mat.transparent ? 'T' : 'O', mat.side,
    ].join('|');
    const hit = this.materialCache.get(key);
    if (hit) return hit;
    this.materialCache.set(key, mat);
    return mat;
  }

  async init(baseUrl: string) {
    this.manifest = await (await fetch(baseUrl + '/manifest.json')).json();
    this.cellSize = this.manifest.cellSizeCm * this.scale;
    return this.manifest;
  }

  get chunks() {
    return this.manifest.chunks;
  }

  private chunkIndex(entry: ChunkEntry) {
    const [cx, cz] = entry.key === 'base' ? [0, 0] : entry.key.split('_').map(Number);
    return { cx, cz };
  }

  /** Load (or keep) all chunks whose cells intersect the given square radius. */
  async update(baseUrl: string, player: THREE.Vector3, radius: number, onProgress?: (done: number, total: number) => void) {
    const wanted: ChunkEntry[] = [];
    for (const c of this.manifest.chunks) {
      if (c.key === 'base') {
        wanted.push(c);
        continue;
      }
      const { cx, cz } = this.chunkIndex(c);
      const minX = cx * this.cellSize, minZ = cz * this.cellSize;
      const maxX = minX + this.cellSize, maxZ = minZ + this.cellSize;
      const nx = Math.max(minX, Math.min(player.x, maxX));
      const nz = Math.max(minZ, Math.min(player.z, maxZ));
      const dx = player.x - nx, dz = player.z - nz;
      if (dx * dx + dz * dz <= radius * radius) wanted.push(c);
    }
    // unload
    const wantedKeys = new Set(wanted.map((c) => c.key));
    for (const [key, chunk] of this.loaded) {
      if (!wantedKeys.has(key)) {
        this.onChunkUnloaded?.(key);
        this.root.remove(chunk.object);
        chunk.object.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.geometry.dispose();
        });
        this.loaded.delete(key);
      }
    }
    // load
    let done = 0;
    const total = wanted.length;
    for (const entry of wanted) {
      if (this.loaded.has(entry.key)) { done++; onProgress?.(done, total); continue; }
      if (this.loading.has(entry.key)) { done++; continue; }
      this.loading.add(entry.key);
      try {
        const chunk = await this.loadChunk(baseUrl, entry);
        this.root.add(chunk.object);
        this.loaded.set(entry.key, chunk);
        const collision = await this.fetchCollision(baseUrl, entry);
        if (collision) this.onChunkLoaded?.(entry.key, collision.vertices, collision.indices);
      } catch (err) {
        console.error('chunk failed', entry.key, err);
      } finally {
        this.loading.delete(entry.key);
        done++;
        onProgress?.(done, total);
      }
    }
  }

  async loadChunk(baseUrl: string, entry: ChunkEntry): Promise<LoadedChunk> {
    const gltf = await this.loader.loadAsync(`${baseUrl}/${entry.file}`);
    const groups = new Map<string, { material: THREE.Material; geoms: THREE.BufferGeometry[] }>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const mat = this.sharedMaterial(rawMat);
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      // meshopt quantization produces mixed integer attribute types; merge needs one type
      for (const name of Object.keys(g.attributes)) {
        const a = g.attributes[name] as THREE.BufferAttribute;
        if (a.array instanceof Float32Array && !a.normalized) continue;
        const n = a.count, size = a.itemSize;
        const out = new Float32Array(n * size);
        for (let i = 0; i < n; i++) {
          out[i * size] = a.getX(i);
          if (size > 1) out[i * size + 1] = a.getY(i);
          if (size > 2) out[i * size + 2] = a.getZ(i);
          if (size > 3) out[i * size + 3] = a.getW(i);
        }
        g.setAttribute(name, new THREE.BufferAttribute(out, size));
      }
      // normalise: keep only attributes shared by everything in the group later
      if (!g.index) {
        const n = g.attributes.position.count;
        g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(Array.from({ length: n }, (_, i) => i), 1) : new THREE.Uint16BufferAttribute(Array.from({ length: n }, (_, i) => i), 1));
      }
      const sig = Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? g.index.array.constructor.name : 'none');
      const key = mat.uuid + '|' + sig;
      let grp = groups.get(key);
      if (!grp) {
        grp = { material: mat, geoms: [] };
        groups.set(key, grp);
      }
      grp.geoms.push(g);
    });

    const group = new THREE.Group();
    group.name = entry.key;
    for (const { material, geoms } of groups.values()) {
      // unify index types to Uint32 for a robust merge
      for (const g of geoms) {
        if (g.index && !(g.index.array instanceof Uint32Array)) {
          g.setIndex(new THREE.Uint32BufferAttribute(Array.from(g.index.array), 1));
        }
      }
      const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
      if (!merged) {
        for (const g of geoms) group.add(new THREE.Mesh(g, material));
        continue;
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.matrixAutoUpdate = false;
      merged.computeBoundingSphere();
      const bs = merged.boundingSphere;
      mesh.userData.radius = bs ? bs.radius : 0;
      group.add(mesh);
    }
    // drop the source data we merged from: the merged meshes are all we keep
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    group.scale.setScalar(this.scale);
    const center = new THREE.Vector3(
      ((entry.min[0] + entry.max[0]) / 2) * this.scale,
      ((entry.min[1] + entry.max[1]) / 2) * this.scale,
      ((entry.min[2] + entry.max[2]) / 2) * this.scale,
    );
    const radius = 0.5 * Math.hypot(entry.max[0] - entry.min[0], entry.max[1] - entry.min[1], entry.max[2] - entry.min[2]) * this.scale;
    return { entry, object: group, center, radius };
  }

  /** Collision geometry precomputed by tools/split_chunks.py (decimated triangle soup). */
  private async fetchCollision(baseUrl: string, entry: ChunkEntry) {
    try {
      const name = entry.file.replace(/\.gltf$/, '');
      const buf = await (await fetch(`${baseUrl}/collision_${name}.bin`)).arrayBuffer();
      const dv = new DataView(buf);
      const vcount = dv.getUint32(0, true);
      const icount = dv.getUint32(4, true);
      const vertices = new Float32Array(buf, 8, vcount * 3);
      const indices = new Uint32Array(buf, 8 + vcount * 12, icount);
      return { vertices, indices };
    } catch (e) {
      console.warn('collision data missing for', entry.key, e);
      return null;
    }
  }

  /**
   * Screen-space size culling: hide meshes whose bounding sphere covers fewer
   * than `minScreen` of the view height at their distance. Big buildings stay,
   * tiny props vanish far away - geometry never loaded twice.
   */
  updateVisibility(cameraPos: THREE.Vector3, minScreen = 0.0035) {
    for (const chunk of this.loaded.values()) {
      const d = Math.max(1, cameraPos.distanceTo(chunk.center) - chunk.radius);
      chunk.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const r = (m.userData.radius as number) || 0;
        m.visible = r / d > minScreen;
      });
    }
  }

  /** Texture filtering quality for all loaded city materials. */
  applyAnisotropy(level: number) {
    const seen = new Set<THREE.Texture>();
    for (const mat of this.materialCache.values()) {
      const m = mat as THREE.MeshStandardMaterial;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const) {
        const tex = m[key];
        if (tex && !seen.has(tex)) {
          seen.add(tex);
          tex.anisotropy = level;
          tex.needsUpdate = true;
        }
      }
    }
  }

  stats() {
    let meshes = 0, triangles = 0;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        meshes++;
        const idx = m.geometry.index;
        triangles += (idx ? idx.count : m.geometry.attributes.position.count) / 3;
      }
    });
    return { chunks: this.loaded.size, meshes, triangles: Math.round(triangles) };
  }
}
