import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Physics } from '../physics/Physics';
import { CityChunks } from '../world/CityChunks';
import { Input } from './Input';
import { Player } from './Player';
import { PlayerCharacter } from './PlayerCharacter';
import { VehicleAssets, DrivableVehicle, TrafficCar } from './Vehicles';
import { Pedestrians } from './Pedestrians';
import { HUD } from './HUD';
import { GameAudio } from './Audio';

interface LevelMeta {
  playerStart: { location: number[]; rotation: number[] };
  lights: { sun?: { rotation: number[] }; sky?: { intensity: number }; fog?: { density: number; inscattering: number[] } };
  lanes: { name: string; points: number[][]; speedLimit: number; next: number[] }[];
  parkedVehicles: { class: string; location: number[]; rotation: number[] }[];
  pedestrianSpawner: { numPedestrians: number; roadCenters: number[]; sidewalkOffset: number; sidewalkZ: number; lineJitter: number } | null;
}

export type PresetName = 'ultra-low' | 'performance' | 'balanced' | 'high';
export const PRESETS: Record<PresetName, { renderScale: number; fpsCap: number; chunkRadius: number; shadows: boolean; minScreen: number; anisotropy: number }> = {
  'ultra-low': { renderScale: 0.5, fpsCap: 30, chunkRadius: 350, shadows: false, minScreen: 0.006, anisotropy: 1 },
  performance: { renderScale: 0.65, fpsCap: 30, chunkRadius: 500, shadows: false, minScreen: 0.0045, anisotropy: 2 },
  balanced: { renderScale: 0.8, fpsCap: 60, chunkRadius: 700, shadows: false, minScreen: 0.0035, anisotropy: 4 },
  high: { renderScale: 1.0, fpsCap: 0, chunkRadius: 1000, shadows: true, minScreen: 0.002, anisotropy: 8 },
};

const ue = (p: number[]) => new THREE.Vector3(p[0] / 100, p[2] / 100, -p[1] / 100);

export class Game {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera!: THREE.PerspectiveCamera;
  input!: Input;
  physics = new Physics();
  city = new CityChunks();
  player!: Player;
  playerChar = null as PlayerCharacter | null;
  vehicleAssets = new VehicleAssets();
  vehicles: DrivableVehicle[] = [];
  traffic: TrafficCar[] = [];
  peds = new Pedestrians();
  hud = new HUD();
  audio = new GameAudio();
  private adaptiveRatio = 1;
  level!: LevelMeta;
  driving: DrivableVehicle | null = null;
  private sun!: THREE.DirectionalLight;
  private clock = new THREE.Clock();
  private accumulator = 0;
  private lastCityUpdate = 0;
  private preset: PresetName = (localStorage.getItem('sandbar.graphics') as PresetName) || 'ultra-low';
  private lastRender = 0;
  private lastAdapt = 0;
  private paused = false;
  private carCamYaw = 0;
  private carCamPitch = -0.12;
  private nearVehicle: DrivableVehicle | null = null;
  private pendingCollisions = new Map<string, { vertices: Float32Array; indices: Uint32Array; centre: THREE.Vector3 }>();
  private laneSamples: { p: THREE.Vector3; yaw: number }[] = [];
  frameCount = 0;
  renderedFrames = 0;
  fps = 0;
  private fpsTime = 0;
  private fpsSince = 0;
  loading = { chunks: 0, chunksTotal: 0, chars: 0 };

  async init(canvas: HTMLCanvasElement, onProgress: (msg: string, pct: number) => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.applyPreset(this.preset);
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 4000);
    this.scene.background = new THREE.Color(0x9fc4e8);
    this.scene.fog = new THREE.FogExp2(0xbfd3e0, 0.0016);
    this.input = new Input(canvas);
    this.input.onKey = (code, down) => this.onKey(code, down);

    onProgress('Starting physics...', 2);
    await this.physics.init();

    onProgress('Loading level data...', 5);
    this.level = await (await fetch('/assets/meta/level.json')).json();
    this.setupLights();
    this.setupSky();

    onProgress('Streaming city...', 8);
    const manifest = await this.city.init('/assets/city/chunks');
    this.city.onChunkLoaded = (key, vertices, indices) => {
      const entry = manifest.chunks.find((c) => c.key === key);
      const centre = entry ? new THREE.Vector3(((entry.min[0] + entry.max[0]) / 2) * 0.01, ((entry.min[1] + entry.max[1]) / 2) * 0.01, ((entry.min[2] + entry.max[2]) / 2) * 0.01) : new THREE.Vector3();
      this.pendingCollisions.set(key, { vertices, indices, centre });
    };
    this.city.onChunkUnloaded = (key) => {
      this.pendingCollisions.delete(key);
      this.physics.removeChunkCollider(key);
    };
    const start = ue(this.level.playerStart.location);
    this.loading.chunksTotal = manifest.chunks.length;
    await this.city.update('/assets/city/chunks', start, PRESETS[this.preset].chunkRadius, (done, total) => {
      onProgress(`Streaming city... ${done}/${total}`, 8 + Math.round((done / total) * 35));
    });
    this.scene.add(this.city.root);

    onProgress('Building collision...', 45);
    this.physics.addSafetyGround();
    let built = 0;
    const nearKeys = [...this.pendingCollisions.entries()].filter(([, c]) => c.centre.distanceTo(start) < 260).sort((a, b) => a[1].centre.distanceTo(start) - b[1].centre.distanceTo(start));
    for (const [key, c] of nearKeys) {
      this.physics.addChunkCollider(key, c.vertices, c.indices);
      this.pendingCollisions.delete(key);
      built++;
      onProgress(`Building collision... ${built}/${nearKeys.length}`, 45 + Math.round((built / Math.max(1, nearKeys.length)) * 8));
    }

    this.player = new Player(this.physics.world, this.input, this.camera);
    this.player.spawn(new THREE.Vector3(start.x, start.y + 1.0, start.z), 0);

    onProgress('Loading characters...', 55);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/characters/quinn-full.glb');
    this.playerChar = new PlayerCharacter(this.player);
    const anims = await this.playerChar.loadFromGltf(gltf);
    this.scene.add(this.playerChar.root);
    this.peds.setModel(gltf);
    if (this.level.pedestrianSpawner) {
      this.peds.setLayout(this.level.pedestrianSpawner.roadCenters, this.level.pedestrianSpawner.sidewalkOffset);
      this.peds.spawn(start.x, start.z, 120, 24, this.level.pedestrianSpawner.roadCenters, this.level.pedestrianSpawner.sidewalkOffset, this.level.pedestrianSpawner.sidewalkZ / 100);
      this.scene.add(this.peds.root);
    }
    console.log('animations', anims);

    onProgress('Loading vehicles...', 70);
    const kinds = await this.vehicleAssets.load('/assets/vehicles');
    console.log('vehicle kinds', kinds);
    // Parked cars: use the Unreal kerb positions; if exact collision says the
    // car would be stuck inside geometry, fall back to the nearest free lane point.
    const half = { x: 2.3, y: 0.6, z: 1.0 };
    const laneSamples: { p: THREE.Vector3; yaw: number }[] = [];
    this.laneSamples = laneSamples;
    for (const lane of this.level.lanes) {
      for (let i = 1; i < lane.points.length; i++) {
        const a = ue(lane.points[i - 1]);
        const b = ue(lane.points[i]);
        for (let k = 0; k < 4; k++) {
          const p = a.clone().lerp(b, (k + 0.5) / 4);
          p.y += 0.9;
          laneSamples.push({ p, yaw: Math.atan2(b.x - a.x, b.z - a.z) });
        }
      }
    }
    const taken: THREE.Vector3[] = [];
    const freeSamples = laneSamples.filter((c) => !this.physics.blocked(c.p, half));
    for (const pv of this.level.parkedVehicles) {
      const v = new DrivableVehicle(this.physics.world, this.vehicleAssets, pv.class);
      const origin = ue(pv.location);
      let best: { p: THREE.Vector3; yaw: number; score: number } | null = null;
      for (const c of freeSamples) {
        if (taken.some((t) => t.distanceTo(c.p) < 12)) continue;
        const score = c.p.distanceTo(origin);
        if (!best || score < best.score) best = { ...c, score };
      }
      const pos = best ? best.p.clone() : origin.clone();
      const yaw = best ? best.yaw : (pv.rotation[1] * Math.PI) / 180;
      taken.push(pos);
      v.spawn(pos, yaw);
      this.scene.add(v.group);
      this.vehicles.push(v);
    }
    // ambient traffic following the exported lane graph
    for (let i = 0; i < 10; i++) {
      const lane = (i * 7) % this.level.lanes.length;
      const pts = this.level.lanes[lane].points;
      if (!pts.length) continue;
      const p = ue(pts[0]);
      const car = new TrafficCar(this.vehicleAssets, ['BP_Clean_E30', 'BP_Clean_Taxi', 'BP_Clean_930', 'BP_Clean_Evoque'][i % 4], p, 0);
      car.lane = lane;
      car.t = (i * 13) % 50;
      car.speed = 7 + (i % 4);
      this.scene.add(car.group);
      this.traffic.push(car);
    }

    // cars placed before their chunk collisions existed may end up wedged inside
    // geometry once the colliders stream in: re-check with the exact meshes and
    // move any blocked car to a free lane point
    const carHalf = { x: 2.3, y: 0.6, z: 1.0 };
    for (const v of this.vehicles) {
      const t = v.body.translation();
      if (!this.physics.blocked(t, carHalf, v.collider)) continue;
      for (const c of laneSamples) {
        if (this.physics.blocked(c.p, carHalf)) continue;
        if (this.vehicles.some((o) => o !== v && o.body.translation() && Math.hypot(o.body.translation().x - c.p.x, o.body.translation().z - c.p.z) < 8)) continue;
        v.body.setTranslation({ x: c.p.x, y: c.p.y, z: c.p.z }, true);
        v.body.setRotation({ x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }, true);
        break;
      }
    }

    this.hud.onResume = () => {
      this.setPaused(false);
      document.getElementById('game-canvas')?.requestPointerLock();
    };
    this.hud.onOpenMenu = () => this.setPaused(true);
    document.addEventListener('pointerlockchange', () => {
      this.hud.showContinue(!document.pointerLockElement && !this.paused);
    });
    this.hud.onRestart = () => location.reload();
    this.hud.onGraphics = (v) => this.applyPreset(v as PresetName);
    this.hud.onVolume = (v) => { localStorage.setItem('sandbar.volume', String(v)); this.audio.setVolume(v); };
    this.hud.onFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); };
    const savedVolume = Number(localStorage.getItem('sandbar.volume'));
    if (Number.isFinite(savedVolume)) this.audio.setVolume(savedVolume);
    window.addEventListener('pointerdown', () => this.audio.start(), { once: true });
    onProgress('Ready', 100);
  }

  private setupLights() {
    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x8c7a66, 1.1);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
    const rot = this.level.lights.sun?.rotation;
    if (rot) {
      // Unreal light rotation (pitch, yaw) -> direction the light shines towards
      const pitch = (rot[0] * Math.PI) / 180;
      const yaw = (rot[1] * Math.PI) / 180;
      const dir = new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.sin(yaw));
      this.sun.position.copy(dir).multiplyScalar(-120);
      this.sun.position.y = Math.abs(this.sun.position.y) + 40;
    } else {
      this.sun.position.set(60, 140, 40);
    }
    this.sun.castShadow = false;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    const fog = this.level.lights.fog;
    if (fog?.density) (this.scene.fog as THREE.FogExp2).density = Math.min(0.004, fog.density * 0.05);
  }

  private skyDome?: THREE.Mesh;
  private setupSky() {
    const geo = new THREE.SphereGeometry(2000, 24, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color(0x2f6bb3) }, bottom: { value: new THREE.Color(0xcfe2f2) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vP; uniform vec3 top; uniform vec3 bottom; void main(){ float h = clamp(normalize(vP).y*1.4, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }',
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.scene.add(this.skyDome);
  }

  applyPreset(name: PresetName) {
    this.preset = name;
    this.adaptiveRatio = 1;
    localStorage.setItem('sandbar.graphics', name);
    const p = PRESETS[name];
    if (this.renderer) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * p.renderScale * this.adaptiveRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.shadowMap.enabled = p.shadows;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    if (this.sun) {
      this.sun.castShadow = p.shadows;
      if (p.shadows) {
        this.sun.shadow.mapSize.set(1024, 1024);
        this.sun.shadow.camera.left = -80;
        this.sun.shadow.camera.right = 80;
        this.sun.shadow.camera.top = 80;
        this.sun.shadow.camera.bottom = -80;
        this.sun.shadow.camera.far = 400;
      }
    }
    this.city.applyAnisotropy(p.anisotropy);
    const select = document.getElementById('setting-graphics') as HTMLSelectElement | null;
    if (select) select.value = name;
  }

  private onKey(code: string, down: boolean) {
    if (!down) return;
    if (this.paused) return;
    if (code === 'KeyE') {
      if (this.driving) this.exitVehicle();
      else if (this.nearVehicle) this.enterVehicle(this.nearVehicle);
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.hud.showPause(p);
    if (p) {
      this.hud.showContinue(false);
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  enterVehicle(v: DrivableVehicle) {
    this.driving = v;
    if (this.playerChar) this.playerChar.root.visible = false;
    this.carCamYaw = 0;
    this.carCamPitch = -0.12;
  }

  exitVehicle() {
    const v = this.driving;
    if (!v) return;
    this.driving = null;
    if (this.playerChar) this.playerChar.root.visible = true;
    const t = v.body.translation();
    this.player.body.setTranslation({ x: t.x + 3, y: t.y + 1.2, z: t.z }, true);
    this.player.velocity.set(0, 0, 0);
  }

  start() {
    requestAnimationFrame(() => this.loop());
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  private updateCityStreaming(now: number) {
    if (now - this.lastCityUpdate < 0.5) return;
    this.lastCityUpdate = now;
    const r = PRESETS[this.preset].chunkRadius;
    void this.city.update('/assets/city/chunks', this.player.position, r).catch((e) => console.error(e));
  }

  private nearCar() {
    let best: DrivableVehicle | null = null;
    let bestD = 4.5;
    for (const v of this.vehicles) {
      const t = v.body.translation();
      const d = Math.hypot(t.x - this.player.position.x, t.z - this.player.position.z);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  private loop() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const cap = PRESETS[this.preset].fpsCap;
    if (cap > 0) {
      const now = performance.now();
      if (now - this.lastRender < 1000 / cap - 1.5) {
        requestAnimationFrame(() => this.loop());
        return;
      }
      this.lastRender = now;
    }
    this.frameCount++;
    const nowMs = performance.now();
    if (this.fpsSince === 0) this.fpsSince = nowMs;
    if (nowMs - this.fpsSince >= 1000) {
      this.fps = (this.frameCount * 1000) / (nowMs - this.fpsSince);
      this.frameCount = 0;
      this.fpsSince = nowMs;
      this.hud.setStats(`${Math.round(this.fps)} fps`);
      this.hud.updateMinimap(this.player.position, this.player.yaw, this.traffic, this.vehicles);
      this.adaptResolution();
    }

    if (!this.paused) {
      const { dx, dy } = this.input.takeMouse();
      if (this.driving) {
        this.carCamYaw -= dx * 0.003;
        this.carCamPitch = Math.max(-0.9, Math.min(0.5, this.carCamPitch - dy * 0.003));
      } else {
        this.player.updateLook(dx, dy);
      }

      const throttle = (this.input.down('KeyW') ? 1 : 0) - (this.input.down('KeyS') ? 1 : 0);
      const steer = (this.input.down('KeyA') ? 1 : 0) - (this.input.down('KeyD') ? 1 : 0);
      const brake = this.input.down('Space') ? 1 : 0;
      const hand = this.input.down('ShiftLeft');
      const sprint = this.input.down('ShiftLeft');

      // fixed physics timestep so the simulation speed does not depend on FPS
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= 1 / 60 && steps < 3) {
        if (this.driving) {
          this.driving.drive(throttle, brake, steer, hand, 1 / 60);
          this.driving.teleportIfFallen();
        } else {
          this.player.update(1 / 60, sprint);
        }
        this.physics.step();
        this.accumulator -= 1 / 60;
        steps++;
      }
      if (steps === 3) this.accumulator = 0;

      if (this.driving) {
        this.driving.syncVisual(dt);
        this.updateCarCamera(dt);
        this.hud.setSpeed(this.driving.speed);
        this.hud.setPrompt('E leave vehicle');
        this.audio.update(this.driving.speed, throttle);
      } else {
        this.playerChar?.update(dt);
        this.nearVehicle = this.nearCar();
        this.hud.setSpeed(null);
        this.hud.setPrompt(this.nearVehicle ? 'E enter vehicle' : null);
        this.audio.update(null, 0);
        this.updateCityStreaming(this.clock.elapsedTime);
      }
      this.drainCollisions();
      this.city.updateVisibility(this.camera.position, PRESETS[this.preset].minScreen);
      this.peds.update(dt, this.player.position);
      for (const car of this.traffic) car.update(dt, this.level.lanes, this.player.position);
    }

    this.renderer.render(this.scene, this.camera);
    this.renderedFrames++;
    requestAnimationFrame(() => this.loop());
  }

  private adaptResolution() {
    // hysteresis: at most one adjustment every 3 seconds, never below 50% of the preset
    const now = performance.now();
    if (now - this.lastAdapt < 3000) return;
    this.lastAdapt = now;
    const base = Math.min(window.devicePixelRatio, 2) * PRESETS[this.preset].renderScale;
    const target = PRESETS[this.preset].fpsCap || 60;
    if (this.fps < target * 0.8 && this.adaptiveRatio > 0.5) {
      this.adaptiveRatio = Math.max(0.5, this.adaptiveRatio - 0.1);
      this.renderer.setPixelRatio(base * this.adaptiveRatio);
    } else if (this.fps > target * 1.15 && this.adaptiveRatio < 1) {
      this.adaptiveRatio = Math.min(1, this.adaptiveRatio + 0.05);
      this.renderer.setPixelRatio(base * this.adaptiveRatio);
    }
  }

  private drainCollisions() {
    if (this.pendingCollisions.size === 0) return;
    let best: { key: string; c: { centre: THREE.Vector3 } } | null = null;
    for (const [key, c] of this.pendingCollisions) {
      if (c.centre.distanceTo(this.player.position) > 300) continue;
      if (!best || c.centre.distanceTo(this.player.position) < best.c.centre.distanceTo(this.player.position)) best = { key, c };
    }
    if (best) {
      const c = this.pendingCollisions.get(best.key)!;
      this.physics.addChunkCollider(best.key, c.vertices, c.indices);
      this.pendingCollisions.delete(best.key);
    }
  }

  private updateCarCamera(dt: number) {
    const v = this.driving!;
    const t = v.body.translation();
    const r = v.body.rotation();
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const back = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
    const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.carCamYaw);
    back.applyQuaternion(yawQ);
    const camPos = new THREE.Vector3(t.x, t.y + 1.6, t.z).addScaledVector(back, 7.5);
    camPos.y += Math.sin(this.carCamPitch) * 4;
    this.camera.position.lerp(camPos, Math.min(1, dt * 8));
    this.camera.lookAt(t.x, t.y + 1.1, t.z);
  }
}
