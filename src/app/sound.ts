/** Everything you hear is synthesised. Silent until asked. */
export class Sound {
  on = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine: { a: OscillatorNode; b: OscillatorNode; c: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null;
  private noise!: AudioBuffer;

  toggle(): boolean {
    this.on = !this.on;
    if (this.on && !this.ctx) this.boot();
    if (this.ctx) {
      void this.ctx.resume();
      this.master.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }
    return this.on;
  }

  private boot(): void {
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 2.5;
    const g = c.createGain();
    g.gain.value = 0;
    const shape = c.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) curve[i] = Math.tanh(((i - 128) / 128) * 3.2);
    shape.curve = curve;
    const osc = (type: OscillatorType, vol: number) => {
      const o = c.createOscillator();
      o.type = type;
      const v = c.createGain();
      v.gain.value = vol;
      o.connect(v).connect(shape);
      o.start();
      return o;
    };
    const e = { a: osc('sawtooth', 0.34), b: osc('sawtooth', 0.26), c: osc('square', 0.18), f, g };
    shape.connect(f).connect(g).connect(this.master);
    this.engine = e;
  }

  /** Speed in m/s, throttle 0–1. */
  rev(v: number, throttle: number, volume = 1): void {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    // Eight gears; revs climb through each and drop on the shift.
    const tops = [22, 30, 38, 46, 54, 63, 72, 84];
    const gear = tops.findIndex((x) => v < x);
    const hi = tops[gear < 0 ? 7 : gear];
    const lo = gear > 0 ? tops[gear - 1] * 0.72 : 4;
    const rpm = 0.5 + 0.5 * Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    const base = 300 * rpm;
    this.engine.a.frequency.setTargetAtTime(base, t, 0.02);
    this.engine.b.frequency.setTargetAtTime(base * 1.503, t, 0.02);
    this.engine.c.frequency.setTargetAtTime(base * 0.5, t, 0.02);
    this.engine.f.frequency.setTargetAtTime(700 + 2600 * throttle * rpm, t, 0.04);
    this.engine.g.gain.setTargetAtTime(volume * (0.09 + 0.1 * throttle), t, 0.05);
  }

  quiet(): void {
    if (this.ctx && this.engine) this.engine.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
  }

  private hiss(type: BiquadFilterType, freq: number, q: number, vol: number, dur: number, to = freq, attack = 0.004): void {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.loop = true;
    s.start(t, Math.random() * 0.4);
    s.stop(t + dur + 0.05);
  }

  private tone(freq: number, vol: number, dur: number, to = freq, type: OscillatorType = 'sine'): void {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  bounce(v: number): void {
    const k = Math.min(1, v / 7);
    this.tone(178, 0.75 * k, 0.17, 88);
    this.tone(410, 0.16 * k, 0.09, 300);
    this.hiss('lowpass', 900, 0.7, 0.25 * k, 0.05);
  }
  net(): void {
    this.hiss('bandpass', 2600, 0.9, 0.75, 0.28, 1100, 0.03);
    this.hiss('highpass', 5200, 0.5, 0.2, 0.16);
  }
  rim(v: number): void {
    const k = Math.min(1, v / 5);
    for (const [f, a, d] of [[523, 0.3, 0.5], [871, 0.2, 0.36], [1420, 0.14, 0.26], [2210, 0.08, 0.16]]) this.tone(f, a * k, d, f * 0.995, 'triangle');
    this.tone(150, 0.4 * k, 0.1, 90);
  }
  board(): void {
    this.tone(120, 0.7, 0.16, 70);
    this.hiss('lowpass', 600, 1, 0.4, 0.07);
  }
  tick(): void {
    this.tone(1250, 0.1, 0.035, 900, 'triangle');
  }
  release(): void {
    this.hiss('bandpass', 800, 1.4, 0.16, 0.14, 1700, 0.03);
  }
  /** Twenty thousand people, roughly. */
  crowd(k: number): void {
    this.hiss('bandpass', 700, 0.5, 0.5 * k, 3.2, 900, 0.35);
    this.hiss('bandpass', 1500, 0.6, 0.28 * k, 2.6, 1100, 0.25);
  }
  verdict(good: boolean): void {
    const n = good ? [392, 523, 659, 784] : [294, 247];
    n.forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 0.34, f, 'triangle'), i * 85));
  }
}
