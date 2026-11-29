// RUNTUH! — synthesised sound effects + a light adaptive music loop.
// Everything is Web Audio oscillators / filtered noise. No audio files.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.muted = false;
    this.musicOn = true;
    this.voices = 0;
    this.maxVoices = 12;
    this.musicTimer = null;
    this.bar = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.16;
      this.musicBus.connect(this.master);
    } catch (e) {
      this.ctx = null; // audio unavailable: the game still plays
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  tone(opts) {
    if (!this.ctx || this.muted || this.voices >= this.maxVoices) return;
    const { type = 'sine', f0 = 440, f1 = null, dur = 0.15, vol = 0.3, at = 0, bus = null } = opts;
    this.voices++;
    const t0 = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t0);
    if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(bus || this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    osc.onended = () => { this.voices--; };
  }

  noise(opts) {
    if (!this.ctx || this.muted || this.voices >= this.maxVoices) return;
    const { dur = 0.3, vol = 0.4, freq = 1200, q = 0.8, at = 0 } = opts;
    this.voices++;
    const t0 = this.ctx.currentTime + at;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = freq; filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter); filter.connect(g); g.connect(this.sfxBus);
    src.start(t0);
    src.onended = () => { this.voices--; };
  }

  // --- named game sounds ---
  click() { this.tone({ type: 'square', f0: 660, f1: 520, dur: 0.06, vol: 0.16 }); }
  place() { this.tone({ type: 'triangle', f0: 320, f1: 180, dur: 0.12, vol: 0.3 }); this.noise({ dur: 0.08, vol: 0.12, freq: 900 }); }
  thud(strength) {
    const s = Math.min(1, strength);
    this.tone({ type: 'sine', f0: 140 + 60 * s, f1: 55, dur: 0.14, vol: 0.25 + 0.35 * s });
    this.noise({ dur: 0.1, vol: 0.1 + 0.2 * s, freq: 500 });
  }
  crack() {
    this.noise({ dur: 0.16, vol: 0.4, freq: 2600, q: 2 });
    this.tone({ type: 'square', f0: 220, f1: 90, dur: 0.1, vol: 0.2 });
  }
  explosion() {
    this.noise({ dur: 0.7, vol: 0.7, freq: 900, q: 0.5 });
    this.tone({ type: 'sine', f0: 120, f1: 30, dur: 0.6, vol: 0.6 });
  }
  pop() { this.tone({ type: 'sine', f0: 500, f1: 900, dur: 0.09, vol: 0.25 }); }
  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone({ type: 'triangle', f0: f, dur: 0.22, vol: 0.3, at: i * 0.11 }));
  }
  lose() {
    const notes = [392, 330, 262];
    notes.forEach((f, i) => this.tone({ type: 'triangle', f0: f, dur: 0.25, vol: 0.25, at: i * 0.14 }));
  }
  whoosh() { this.noise({ dur: 0.25, vol: 0.2, freq: 1800, q: 1.5 }); }

  // --- music: a gentle 8-bar loop, scheduled ahead, intensity follows danger ---
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const bass = [130.8, 98, 110, 146.8]; // C3 G2 A2 D3
    const arp = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46];
    const stepDur = 0.24;
    let nextTime = this.ctx.currentTime + 0.1;
    let step = 0;
    const tick = () => {
      if (!this.ctx) return;
      while (nextTime < this.ctx.currentTime + 0.4) {
        if (!this.muted && this.musicOn) {
          const bar = Math.floor(step / 16) % 4;
          if (step % 16 === 0) this.tone({ type: 'sine', f0: bass[bar], dur: 1.6, vol: 0.35, at: nextTime - this.ctx.currentTime, bus: this.musicBus });
          if (step % 2 === 0) {
            const n = arp[(step / 2) % arp.length];
            this.tone({ type: 'triangle', f0: n, dur: 0.2, vol: 0.12, at: nextTime - this.ctx.currentTime, bus: this.musicBus });
          }
        }
        step++;
        nextTime += stepDur;
      }
      this.musicTimer = setTimeout(tick, 120);
    };
    tick();
  }
  stopMusic() {
    if (this.musicTimer) { clearTimeout(this.musicTimer); this.musicTimer = null; }
  }
}
