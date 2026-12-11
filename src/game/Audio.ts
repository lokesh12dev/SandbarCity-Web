/**
 * Minimal procedural audio: engine hum for the driven car and a soft city
 * ambience. The Unreal project uses recorded sound assets; those are not part
 * of the glTF export, so the browser build synthesises equivalent sounds.
 */
export class GameAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private engineOsc?: OscillatorNode;
  private engineGain?: GainNode;
  private engineFilter?: BiquadFilterNode;
  private ambienceGain?: GainNode;
  private volume = 0.7;
  started = false;

  start() {
    if (this.started) return;
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);

    // engine: two detuned saw oscillators through a low-pass filter
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 400;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    this.engineOsc.start();

    // city ambience: filtered noise loop
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.25;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const ambFilter = this.ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 500;
    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.05;
    noise.connect(ambFilter).connect(this.ambienceGain).connect(this.master);
    noise.start();
    this.started = true;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** speedKmh drives engine pitch and loudness; null when on foot. */
  update(speedKmh: number | null, throttle: number) {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const t = this.ctx.currentTime;
    if (speedKmh === null) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.15);
      return;
    }
    const norm = Math.min(1, Math.abs(speedKmh) / 120);
    this.engineOsc.frequency.setTargetAtTime(45 + norm * 130 + throttle * 18, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + norm * 1600, t, 0.1);
    this.engineGain.gain.setTargetAtTime(0.12 + norm * 0.1 + Math.abs(throttle) * 0.06, t, 0.1);
  }
}
