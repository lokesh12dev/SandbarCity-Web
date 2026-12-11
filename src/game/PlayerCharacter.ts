import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Physics } from '../physics/Physics';
import { CityChunks } from '../world/CityChunks';
import { Input } from './Input';
import { Player } from './Player';

/**
 * Player character visual: skeletal mesh + animation state machine, driven by
 * the physics capsule from Player.
 */
export class PlayerCharacter {
  readonly root = new THREE.Group();
  private mixer?: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current?: THREE.AnimationAction;
  private currentName = '';
  private model?: THREE.Object3D;

  constructor(private player: Player) {}

  async loadFromGltf(gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }): Promise<number> {
    const model = gltf.scene;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
      }
    });
    this.model = model;
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      this.actions.set(clip.name, action);
    }
    return gltf.animations.length;
  }

  private play(name: string, fade = 0.18) {
    if (this.currentName === name) return;
    const next = this.actions.get(name);
    if (!next) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, fade, false);
    this.current = next;
    this.currentName = name;
  }

  update(dt: number) {
    const speed = this.player.forwardSpeed();
    const p = this.player.position;
    this.root.position.set(p.x, p.y - this.player.halfHeight, p.z);
    this.root.rotation.y = this.player.yaw + Math.PI / 2;
    if (this.mixer) {
      if (!this.player.grounded) {
        this.play('jump', 0.08);
        if (this.player.velocity.y < -1.5) this.play('fall', 0.1);
      } else if (speed > 6.5) this.play('jog');
      else if (speed > 0.25) this.play('walk');
      else this.play('idle');
      this.mixer.update(dt);
    }
  }
}
