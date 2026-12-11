import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Input } from './Input';

/**
 * Third-person player: a Rapier kinematic capsule with autostep, plus a
 * spring-arm camera that collides with the city.
 */
export class Player {
  body!: RAPIER.RigidBody;
  collider!: RAPIER.Collider;
  controller!: RAPIER.KinematicCharacterController;
  position = new THREE.Vector3();
  velocity = new THREE.Vector3();
  yaw = 0;
  pitch = -0.15;
  grounded = false;
  private cameraDistance = 4.2;
  readonly radius = 0.34;
  readonly halfHeight = 0.88;
  readonly eyeOffset = 0.65;

  constructor(private world: RAPIER.World, private input: Input, private camera: THREE.PerspectiveCamera) {
    this.controller = world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, true);
    this.controller.enableSnapToGround(0.4);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((36 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(80);
  }

  spawn(pos: THREE.Vector3, yaw = 0) {
    this.yaw = yaw;
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z);
    this.body = this.world.createRigidBody(bodyDesc);
    const cylHalf = this.halfHeight - this.radius;
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(cylHalf, this.radius), this.body);
    this.position.copy(pos);
  }

  /** look direction from mouse */
  updateLook(dx: number, dy: number, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * sensitivity));
  }

  update(dt: number, sprinting: boolean) {
    const speed = sprinting ? 9.5 : 5.0;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    if (this.input.down('KeyW')) wish.add(forward);
    if (this.input.down('KeyS')) wish.sub(forward);
    if (this.input.down('KeyD')) wish.add(right);
    if (this.input.down('KeyA')) wish.sub(right);
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);

    // horizontal velocity with a little acceleration, vertical with gravity
    this.velocity.x += (wish.x - this.velocity.x) * Math.min(1, dt * 12);
    this.velocity.z += (wish.z - this.velocity.z) * Math.min(1, dt * 12);
    if (this.grounded && this.input.down('Space')) {
      this.velocity.y = 4.6;
      this.grounded = false;
    }
    this.velocity.y -= 9.81 * dt;

    const desired = { x: this.velocity.x * dt, y: this.velocity.y * dt, z: this.velocity.z * dt };
    this.controller.computeColliderMovement(this.collider, desired);
    const corrected = this.controller.computedMovement();
    const t = this.body.translation();
    const next = { x: t.x + corrected.x, y: t.y + corrected.y, z: t.z + corrected.z };
    this.body.setNextKinematicTranslation(next);
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocity.y < 0) this.velocity.y = 0;
    this.position.set(next.x, next.y, next.z);

    // camera: orbit around the head, pulled in when a wall is behind
    const head = new THREE.Vector3(next.x, next.y + this.eyeOffset, next.z);
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      -Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    let dist = this.cameraDistance;
    const ray = new RAPIER.Ray({ x: head.x, y: head.y, z: head.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRay(ray, dist + 0.3, true, undefined, undefined, this.collider);
    if (hit) dist = Math.max(1.0, hit.timeOfImpact - 0.25);
    this.camera.position.copy(head).addScaledVector(dir, dist);
    this.camera.lookAt(head);
  }

  forwardSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }
}
