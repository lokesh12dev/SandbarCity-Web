import RAPIER from '@dimforge/rapier3d-compat';

export interface ColliderBox {
  /** centre x, y, z in metres */
  c: [number, number, number];
  /** half extents */
  h: [number, number, number];
  yaw: number;
}

export class Physics {
  world!: RAPIER.World;
  private boxes: ColliderBox[] = [];

  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.integrationParameters.dt = 1 / 60;
  }

  get R() {
    return RAPIER;
  }

  async loadCityColliders(url: string) {
    const data: { boxes: number[][] } = await (await fetch(url)).json();
    for (const b of data.boxes) {
      this.boxes.push({ c: [b[0], b[1], b[2]], h: [b[3], b[4], b[5]], yaw: b[6] });
    }
    for (const box of this.boxes) {
      const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(box.c[0], box.c[1], box.c[2])
        .setRotation(new RAPIER.Quaternion(0, Math.sin(box.yaw / 2), 0, Math.cos(box.yaw / 2)));
      const body = this.world.createRigidBody(bodyDesc);
      const colliderDesc = RAPIER.ColliderDesc.cuboid(box.h[0], box.h[1], box.h[2]).setFriction(0.8);
      this.world.createCollider(colliderDesc, body);
    }
    return this.boxes.length;
  }

  step() {
    this.world.step();
  }

  /** flat safety floor below the city, in case a streamed chunk is not loaded yet */
  addSafetyGround() {
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.5, 2000), ground);
  }

  private chunkBodies = new Map<string, RAPIER.RigidBody>();

  /** Exact triangle-mesh collision for one streamed city chunk (world space). */
  addChunkCollider(key: string, vertices: Float32Array, indices: Uint32Array) {
    if (this.chunkBodies.has(key)) this.removeChunkCollider(key);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // merge duplicates and drop degenerate / bad-topology triangles: Rapier panics on them
    const flags = RAPIER.TriMeshFlags.MERGE_DUPLICATE_VERTICES | RAPIER.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES | RAPIER.TriMeshFlags.DELETE_BAD_TOPOLOGY_TRIANGLES;
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices, flags).setFriction(0.8);
    this.world.createCollider(desc, body);
    this.chunkBodies.set(key, body);
  }

  removeChunkCollider(key: string) {
    const b = this.chunkBodies.get(key);
    if (b) {
      this.world.removeRigidBody(b);
      this.chunkBodies.delete(key);
    }
  }

  /** True when an axis-aligned box at pos would overlap any static collider. */
  blocked(pos: { x: number; y: number; z: number }, half: { x: number; y: number; z: number }, exclude?: RAPIER.Collider) {
    const shape = new RAPIER.Cuboid(half.x, half.y, half.z);
    const hit = this.world.intersectionWithShape(pos, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, undefined, exclude);
    return !!hit;
  }
}
