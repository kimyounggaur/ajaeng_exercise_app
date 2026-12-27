// 확인용 합성음: 음높이와 활의 움직임만 들려준다. 실제 아쟁 소리가 아니다
export class Voice {
  constructor() { this.on = false; this.c = null; }
  build() {
    const c = (this.c = new AudioContext()), n = 24, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = (1 / i ** 0.95) * (i % 5 === 0 ? 0.45 : 1) * (i === 1 ? 0.8 : 1);
    this.o = c.createOscillator(); this.o.setPeriodicWave(c.createPeriodicWave(re, im)); this.g = c.createGain(); this.g.gain.value = 0; const body = [[210, 2.2, 5], [480, 1.8, 4], [1250, 1.6, 3]].map(([f, q, d]) => { const b = c.createBiquadFilter(); b.type = "peaking"; b.frequency.value = f; b.Q.value = q; b.gain.value = d; return b; }), low = c.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 2300; low.Q.value = 0.5;
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), x = buf.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const hp = c.createBiquadFilter(); hp.type = "bandpass"; hp.frequency.value = 2600; hp.Q.value = 0.6; const ng = c.createGain(); ng.gain.value = 0.035;
    this.o.connect(body[0]).connect(body[1]).connect(body[2]).connect(low).connect(this.g); s.connect(hp).connect(ng).connect(this.g); this.m = c.createGain(); this.m.gain.value = 0.16; this.g.connect(this.m).connect(c.destination); this.o.start(); s.start();
  }
  toggle() { this.on = !this.on; if (this.on && !this.c) this.build(); if (this.on) this.c.resume(); else if (this.c) this.g.gain.setTargetAtTime(0, this.c.currentTime, 0.03); }
  set(midi, gain) { if (!this.on || !this.c) return; const t = this.c.currentTime; this.o.frequency.setTargetAtTime(440 * 2 ** ((midi - 69) / 12), t, 0.012); this.g.gain.setTargetAtTime(gain, t, 0.05); }
}
