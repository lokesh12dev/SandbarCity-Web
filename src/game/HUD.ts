/** Small DOM HUD: speed, interaction prompt, pause menu, settings. */
export class HUD {
  private speed = document.getElementById('hud-speed')!;
  private speedValue = document.getElementById('speed-value')!;
  private prompt = document.getElementById('hud-prompt')!;
  private stats = document.getElementById('hud-stats')!;
  private hud = document.getElementById('hud')!;
  private pause = document.getElementById('pause-menu')!;
  onResume?: () => void;
  onRestart?: () => void;
  onFullscreen?: () => void;
  onOpenMenu?: () => void;
  onGraphics?: (v: string) => void;
  onVolume?: (v: number) => void;

  constructor() {
    this.hud.hidden = false;
    this.pause.querySelector('[data-action="resume"]')?.addEventListener('click', () => this.onResume?.());
    this.pause.querySelector('[data-action="restart"]')?.addEventListener('click', () => this.onRestart?.());
    this.pause.querySelector('[data-action="fullscreen"]')?.addEventListener('click', () => this.onFullscreen?.());
    (document.getElementById('setting-graphics') as HTMLSelectElement).addEventListener('change', (e) => this.onGraphics?.((e.target as HTMLSelectElement).value));
    document.getElementById('open-menu')?.addEventListener('click', () => this.onOpenMenu?.());
    (document.getElementById('setting-volume') as HTMLInputElement).addEventListener('input', (e) => this.onVolume?.(Number((e.target as HTMLInputElement).value)));
  }

  setSpeed(kmh: number | null) {
    this.speed.hidden = kmh === null;
    if (kmh !== null) this.speedValue.textContent = String(Math.round(kmh));
  }

  setPrompt(text: string | null) {
    this.prompt.hidden = !text;
    if (text) this.prompt.textContent = text;
  }

  private continueHint = document.getElementById('continue-hint');

  showContinue(show: boolean) {
    if (this.continueHint) this.continueHint.hidden = !show;
  }

  setStats(text: string) {
    this.stats.textContent = text;
  }

  showPause(show: boolean) {
    this.pause.hidden = !show;
  }

  get paused() {
    return !this.pause.hidden;
  }

  private minimap = document.getElementById('minimap') as HTMLCanvasElement | null;
  private roadCentres = [-108, -36, 36, 108];

  /** North-up minimap centred on the player: road grid, traffic, cars, player arrow. */
  updateMinimap(pos: { x: number; z: number }, yaw: number, traffic: { pos: { x: number; z: number } }[], vehicles: { body: { translation(): { x: number; z: number } } }[]) {
    const c = this.minimap;
    if (!c) return;
    const g = c.getContext('2d');
    if (!g) return;
    const W = c.width, H = c.height;
    const range = 130; // metres shown across the map
    const scale = W / (range * 2);
    const toX = (x: number) => W / 2 + (x - pos.x) * scale;
    const toY = (z: number) => H / 2 + (z - pos.z) * scale;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(10,12,16,0.55)';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 20 * scale;
    for (const r of this.roadCentres) {
      g.beginPath(); g.moveTo(toX(-200), toY(r)); g.lineTo(toX(200), toY(r)); g.stroke();
      g.beginPath(); g.moveTo(toX(r), toY(-200)); g.lineTo(toX(r), toY(200)); g.stroke();
    }
    g.fillStyle = '#ffffff';
    for (const t of traffic) {
      g.beginPath(); g.arc(toX(t.pos.x), toY(t.pos.z), 2.4, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#8fa4c4';
    for (const v of vehicles) {
      const p = v.body.translation();
      g.beginPath(); g.arc(toX(p.x), toY(p.z), 2.2, 0, Math.PI * 2); g.fill();
    }
    g.save();
    g.translate(toX(pos.x), toY(pos.z));
    g.rotate(-yaw);
    g.fillStyle = '#ffcf5c';
    g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
    g.restore();
  }
}
