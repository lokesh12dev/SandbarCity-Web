import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import RAPIER from '@dimforge/rapier3d-compat';

export interface VehicleDef {
  class: string;
  body: string | null;
  wheels: (string | null)[];
  wheelCentres: number[][];
  wheelRadii: number[];
  wheelVisualRadius: number;
  chassis: string | null;
}

/** Loads the exported car meshes and hands out lightweight visual clones. */
export class VehicleAssets {
  private defs = new Map<string, VehicleDef>();
  private chassis: THREE.Object3D | null = null;
  private wheels = new Map<string, THREE.Object3D>();

  async load(base: string) {
    const defs: Record<string, VehicleDef> = await (await fetch(base + '/vehicles.json')).json();
    for (const [k, v] of Object.entries(defs)) this.defs.set(k, v);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const chassis = await loader.loadAsync(`${base}/meshes/SK_CarChassis.glb`);
    this.chassis = chassis.scene;
    const wheelFiles = new Set<string>();
    for (const d of this.defs.values()) for (const w of d.wheels) if (w) wheelFiles.add(w);
    for (const f of wheelFiles) {
      const g = await loader.loadAsync(`${base}/meshes/${f}`);
      this.wheels.set(f, g.scene);
    }
    return this.defs.size;
  }

  def(kind: string) {
    return this.defs.get(kind) ?? this.defs.get('BP_Clean_E30')!;
  }

  private prepare(src: THREE.Object3D) {
    const obj = cloneSkeleton(src);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return obj;
  }

  createVisual(kind: string): { group: THREE.Group; wheels: THREE.Object3D[] } {
    const def = this.def(kind);
    const group = new THREE.Group();
    if (this.chassis) group.add(this.prepare(this.chassis));
    const wheels: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const wf = def.wheels[i];
      const src = wf ? this.wheels.get(wf) : undefined;
      const w = src ? this.prepare(src) : new THREE.Object3D();
      const c = def.wheelCentres[i] ?? [0, 0, 0];
      // Unreal cm (x fwd, y right, z up) -> glTF metres (x, z, -y)
      w.position.set(c[0] / 100, c[2] / 100, -c[1] / 100);
      group.add(w);
      wheels.push(w);
    }
    return { group, wheels };
  }
}

export interface VehicleConfig {
  engineForce: number;
  brakeForce: number;
  maxSteer: number;
  mass: number;
}

export const DEFAULT_CONFIG: VehicleConfig = { engineForce: 10.0, brakeForce: 30.0, maxSteer: 1.6, mass: 1300 };

/**
 * Drivable car. Unreal uses a full Chaos simulation; in the browser we use an
 * arcade rigid body (yaw-only rotations, engine/brake forces, lateral grip)
 * which keeps the driving feel while staying stable at any frame rate.
 */
export class DrivableVehicle {
  body!: RAPIER.RigidBody;
  collider!: RAPIER.Collider;
  group: THREE.Group;
  wheels: THREE.Object3D[];
  readonly kind: string;
  speed = 0;
  private wheelRadius = 0.36;
  private lastSteer = 0;

  constructor(private world: RAPIER.World, private assets: VehicleAssets, kind: string, private cfg = DEFAULT_CONFIG) {
    this.kind = kind;
    const vis = assets.createVisual(kind);
    this.group = vis.group;
    this.wheels = vis.wheels;
    const def = assets.def(kind);
    if (def.wheelRadii.length && def.wheelRadii[0]) this.wheelRadius = def.wheelRadii[0] / 100;
  }

  spawn(pos: THREE.Vector3, yaw: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .enabledRotations(false, true, false)
        .setLinearDamping(0.03)
        .setAngularDamping(1.2)
        .setCcdEnabled(true),
    );
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(2.05, 0.45, 0.95).setMass(this.cfg.mass).setFriction(0.55), this.body);
    return this.collider;
  }

  drive(throttle: number, brake: number, steer: number, handbrake: boolean, dt: number) {
    const rot = this.body.rotation();
    const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const right = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const vel = this.body.linvel();
    const speed = fwd.x * vel.x + fwd.z * vel.z;
    this.speed = Math.abs(speed) * 3.6;
    this.lastSteer = steer;

    const mass = this.cfg.mass;
    if (throttle !== 0) {
      this.body.applyImpulse({ x: fwd.x * throttle * this.cfg.engineForce * mass * dt, y: 0, z: fwd.z * throttle * this.cfg.engineForce * mass * dt }, true);
    }
    if (brake > 0) {
      const b = -Math.sign(speed) * Math.min(Math.abs(speed), this.cfg.brakeForce) * mass * 0.1 * dt;
      this.body.applyImpulse({ x: fwd.x * b, y: 0, z: fwd.z * b }, true);
    }
    // steering: angular velocity target proportional to speed
    const speedFactor = Math.max(-1, Math.min(1, speed / 10));
    const targetYawRate = steer * this.cfg.maxSteer * speedFactor;
    const av = this.body.angvel();
    this.body.setAngvel({ x: 0, y: av.y + (targetYawRate - av.y) * Math.min(1, dt * 6), z: 0 }, true);
    // lateral grip: cancel sideways velocity
    const lateral = right.x * vel.x + right.z * vel.z;
    const grip = handbrake ? 0.15 : 0.85;
    this.body.applyImpulse({ x: -right.x * lateral * mass * grip * dt * 4, y: 0, z: -right.z * lateral * mass * grip * dt * 4 }, true);
  }

  syncVisual(dt: number, steer = this.lastSteer) {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.group.position.set(t.x, t.y - 0.55, t.z);
    this.group.quaternion.set(r.x, r.y, r.z, r.w);
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      w.rotation.y = i < 2 ? -steer * 0.4 : 0;
      w.rotation.x -= this.speed * dt * 0.05;
    }
  }

  teleportIfFallen() {
    const t = this.body.translation();
    if (t.y < -5 || Math.abs(t.x) > 1500 || Math.abs(t.z) > 1500) {
      this.body.setTranslation({ x: 0, y: 2, z: -25 }, true);
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }
}

/** Ambient AI car following the city traffic lanes. */
export class TrafficCar {
  group: THREE.Group;
  lane = 0;
  t = 0;
  speed = 8;
  private wheels: THREE.Object3D[];
  stopped = false;

  constructor(assets: VehicleAssets, kind: string, public pos: THREE.Vector3, public yaw: number) {
    const vis = assets.createVisual(kind);
    this.group = vis.group;
    this.wheels = vis.wheels;
  }

  update(dt: number, lanes: { points: number[][] }[], playerPos: THREE.Vector3) {
    const lane = lanes[this.lane];
    if (!lane || lane.points.length < 2) return;
    const pts = lane.points.map((p) => new THREE.Vector3(p[0] / 100, p[2] / 100, -p[1] / 100));
    const total = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]) : 0), 0);
    this.t += (this.stopped ? 0 : this.speed) * dt;
    if (this.t >= total) {
      this.t = 0;
      this.lane = (this.lane + 7) % lanes.length;
      return;
    }
    let d = this.t;
    for (let i = 1; i < pts.length; i++) {
      const seg = pts[i].distanceTo(pts[i - 1]);
      if (d <= seg) {
        const a = pts[i - 1], b = pts[i];
        this.pos.lerpVectors(a, b, d / seg);
        this.yaw = Math.atan2(b.x - a.x, b.z - a.z);
        break;
      }
      d -= seg;
    }
    this.group.position.set(this.pos.x, this.pos.y + 0.1, this.pos.z);
    this.group.rotation.y = this.yaw;
    for (const w of this.wheels) w.rotation.x -= this.speed * dt * 2;
  }
}
