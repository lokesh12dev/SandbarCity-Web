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
  onGraphics?: (v: string) => void;
  onVolume?: (v: number) => void;

  constructor() {
    this.hud.hidden = false;
    this.pause.querySelector('[data-action="resume"]')?.addEventListener('click', () => this.onResume?.());
    this.pause.querySelector('[data-action="restart"]')?.addEventListener('click', () => this.onRestart?.());
    (document.getElementById('setting-graphics') as HTMLSelectElement).addEventListener('change', (e) => this.onGraphics?.((e.target as HTMLSelectElement).value));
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

  setStats(text: string) {
    this.stats.textContent = text;
  }

  showPause(show: boolean) {
    this.pause.hidden = !show;
  }

  get paused() {
    return !this.pause.hidden;
  }
}
