import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

interface Ped {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  action: THREE.AnimationAction;
  rect: { minX: number; minZ: number; maxX: number; maxZ: number };
  t: number;
  speed: number;
  dir: number;
}

/**
 * Ambient pedestrians walking the block perimeters, like the Unreal
 * CityPedestrianSpawner but with a small pooled set around the player.
 */
export class Pedestrians {
  readonly root = new THREE.Group();
  private peds: Ped[] = [];
  private template: THREE.Object3D | null = null;
  private clip: THREE.AnimationClip | null = null;
  private idleClip: THREE.AnimationClip | null = null;

  setModel(gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }) {
    this.template = gltf.scene;
    this.clip = gltf.animations.find((c) => c.name === 'walk') ?? gltf.animations[0] ?? null;
    this.idleClip = gltf.animations.find((c) => c.name === 'idle') ?? null;
  }

  spawn(cx: number, cz: number, radius: number, count: number, roadCenters: number[], offset: number, height: number) {
    if (!this.template || !this.clip) return;
    const centres = roadCenters.map((v) => v / 100);
    while (this.peds.length < count) {
      const root = new THREE.Group();
      const model = cloneSkeleton(this.template);
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.frustumCulled = true;
      });
      root.add(model);
      const mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(this.clip);
      action.play();
      const ped: Ped = { root, mixer, action, rect: this.randomRect(), t: Math.random() * 100, speed: 1.2 + Math.random() * 0.5, dir: 1 };
      root.position.set(ped.rect.minX, height, ped.rect.minZ);
      this.root.add(root);
      this.peds.push(ped);
      mixer.setTime(Math.random() * 2);
    }
    // respawn pedestrians whose block is far from the player
    for (const ped of this.peds) {
      const d = Math.hypot((ped.rect.minX + ped.rect.maxX) / 2 - cx, (ped.rect.minZ + ped.rect.maxZ) / 2 - cz);
      if (d > radius) {
        ped.rect = this.randomRect();
        ped.t = 0;
      }
    }
  }

  private blockCentres: number[] = [-108, -36, 36, 108];
  private offset = 12.7;
  setLayout(roadCenters: number[], offset: number) {
    this.blockCentres = roadCenters.map((v) => v / 100);
    this.offset = offset / 100;
  }

  private randomRect() {
    const c = this.blockCentres;
    const i = Math.floor(Math.random() * (c.length - 1));
    const j = Math.floor(Math.random() * (c.length - 1));
    const x0 = c[i] + this.offset, x1 = c[i + 1] - this.offset;
    const z0 = c[j] + this.offset, z1 = c[j + 1] - this.offset;
    return { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) };
  }

  update(dt: number, playerPos: THREE.Vector3) {
    for (const ped of this.peds) {
      const { rect } = ped;
      const w = rect.maxX - rect.minX, h = rect.maxZ - rect.minZ;
      const per = 2 * (w + h);
      ped.t = (ped.t + ped.speed * dt * ped.dir + per) % per;
      let d = ped.t, x = rect.minX, z = rect.minZ, yaw = 0;
      if (d < w) { x += d; yaw = Math.PI / 2; }
      else if ((d -= w) < h) { x = rect.maxX; z += d; yaw = 0; }
      else if ((d -= h) < w) { x = rect.maxX - d; z = rect.maxZ; yaw = -Math.PI / 2; }
      else { d -= w; x = rect.minX; z = rect.maxZ - d; yaw = Math.PI; }
      ped.root.position.set(x, ped.root.position.y, z);
      ped.root.rotation.y = yaw + Math.PI / 2;
      const dist = ped.root.position.distanceTo(playerPos);
      ped.root.visible = dist < 90;
      if (dist < 70) ped.mixer.update(dt);
    }
  }
}
