// 아쟁 합성음. 활로 켜는 줄의 물리 모델을 AudioWorklet(aj_voice_worklet.js)에서 돌린다. 녹음한 소리가 아니라 계산한 소리다
// AudioWorklet을 쓸 수 없는 브라우저에서는 예전의 간단한 소리(배음을 더한 파형)를 낸다. 만든 과정과 잰 값은 src/voice/README.txt에 있다
const SRC = new URL("./aj_voice_worklet.js", import.meta.url).href;

export class Voice {
  constructor() {
    this.on = false; this.c = null; this.m = null; this.node = null; this.p = null; this.simple = null; this.cfg = null;
    this.last = [60, 0, 1, 0]; this.sent = [NaN, NaN, NaN, NaN]; this.susTimer = null; this.asleep = false; this.muted = false; this.vol = 1;
    fetch(SRC).catch(() => {});                                                        // 처음 누른 음이 늦지 않게 미리 받아 둔다
  }
  build() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    const c = (this.c = new AC()), m = (this.m = c.createGain()); m.gain.value = this.vol; m.connect(c.destination);
    const plain = () => { this.node = null; this.simple ??= simpleVoice(c, m); this.sent.fill(NaN); this.send(); };
    if (!c.audioWorklet || typeof AudioWorkletNode !== "function") { plain(); return; }
    c.audioWorklet.addModule(SRC).then(() => {
      const n = new AudioWorkletNode(c, "ajaeng-voice", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); n.onprocessorerror = () => { n.disconnect(); plain(); };
      n.connect(m); this.p = ["midi", "gain", "dir", "key"].map((k) => n.parameters.get(k)); this.node = n; if (this.cfg) n.port.postMessage(this.cfg); this.sent.fill(NaN); this.send();
    }).catch(plain);
  }
  /** 소리를 낼 준비를 한다. 쉬게 했거나 휴대폰이 멈춰 둔 소리 장치를 깨운다. 화면을 누른 순간에 불러야 한다 */
  wake() {
    if (!this.on) return; clearTimeout(this.susTimer); this.susTimer = null; if (!this.c) this.build(); const c = this.c; if (!c) return;
    if (this.asleep || c.state !== "running") { this.asleep = false; c.resume().catch(() => {}); }
    if (this.muted) { this.muted = false; const t = c.currentTime; this.m.gain.cancelScheduledValues(t); this.m.gain.setTargetAtTime(this.vol, t, 0.01); }
  }
  /** 곧바로 조용하게 한다. suspend: 꺼 두었거나 화면이 가려졌으면 소리 장치도 쉬게 한다 */
  mute(suspend = true) {
    clearTimeout(this.susTimer); this.susTimer = null; this.last[1] = 0; const c = this.c; if (!c) return; this.send(); this.muted = true;
    const t = c.currentTime; this.m.gain.cancelScheduledValues(t); this.m.gain.setTargetAtTime(0, t, 0.03);
    if (suspend && c.state === "running") this.susTimer = setTimeout(() => {
      this.susTimer = null; if ((this.on && !globalThis.document?.hidden) || c.state !== "running") return;
      this.node?.port.postMessage({ reset: true }); this.asleep = true; c.suspend().catch(() => { this.asleep = false; });      // 다시 켤 때 앞 음의 여음이 새어 나오지 않게 지우고 쉰다
    }, 160);
  }
  /** 전체 크기(0~1). 따라 켜기에서 길잡이 소리를 작게 한다. 활의 세기(set의 gain)로 줄이면 음색과 음높이까지 달라지므로 여기서 줄인다 */
  level(v) { this.vol = v; if (!this.m || this.muted) return; const t = this.c.currentTime; this.m.gain.cancelScheduledValues(t); this.m.gain.setTargetAtTime(v, t, 0.03); }
  /** 소리를 낼 준비가 되었는지. 소리를 꺼 두었거나 소리 장치가 없으면 기다릴 것이 없으므로 참이다 */
  get ready() { return !this.on || !this.c || (!!(this.node || this.simple) && this.c.state === "running"); }
  /** 예비 박의 딱 소리를 after초 뒤에 낸다. 길잡이 소리의 크기(level)와 상관없다 */
  click(after = 0, strong = false) {
    const c = this.c; if (!this.on || !c || this.muted || c.state !== "running") return; const t = c.currentTime + Math.max(0, after), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = strong ? 1800 : 1300; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.28, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.09);
  }
  toggle() { this.on = !this.on; if (this.on) { this.wake(); this.send(); } else this.mute(true); }
  /** midi: 음높이(소수 가능), gain: 활의 세기 0~1, dir: 활의 방향(+1 당김, −1 밂), key: 켜는 줄의 번호 1~8(모르면 0) */
  set(midi, gain, dir = 1, key = 0) { const l = this.last; l[0] = midi; l[1] = gain; l[2] = dir < 0 ? -1 : 1; l[3] = key; if (this.on) this.send(); }
  /** 소리의 성격을 바꾼다. 이름과 범위는 aj_voice_worklet.js의 config에 있다. 예: { hiss: 0.1, rough: 0.05 } */
  configure(o) { this.cfg = { ...this.cfg, ...o }; this.node?.port.postMessage(o); }
  // 바뀐 값만 보낸다
  send() {
    const l = this.last, s = this.sent; if (this.node) { for (let i = 0; i < 4; i++) if (l[i] !== s[i]) this.p[i].value = s[i] = l[i]; }
    else if (this.simple && (l[0] !== s[0] || l[1] !== s[1])) { this.simple(l[0], l[1]); s[0] = l[0]; s[1] = l[1]; }
  }
}

// 예전의 확인용 소리: 배음 23개를 더한 파형에 공명 셋과 활 잡음을 얹는다
function simpleVoice(c, out) {
  const n = 24, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = (1 / i ** 0.95) * (i % 5 === 0 ? 0.45 : 1) * (i === 1 ? 0.8 : 1);
  const o = c.createOscillator(); o.setPeriodicWave(c.createPeriodicWave(re, im)); const g = c.createGain(); g.gain.value = 0; const body = [[210, 2.2, 5], [480, 1.8, 4], [1250, 1.6, 3]].map(([f, q, d]) => { const b = c.createBiquadFilter(); b.type = "peaking"; b.frequency.value = f; b.Q.value = q; b.gain.value = d; return b; }), low = c.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 2300; low.Q.value = 0.5;
  const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), x = buf.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const hp = c.createBiquadFilter(); hp.type = "bandpass"; hp.frequency.value = 2600; hp.Q.value = 0.6; const ng = c.createGain(); ng.gain.value = 0.035;
  o.connect(body[0]).connect(body[1]).connect(body[2]).connect(low).connect(g); s.connect(hp).connect(ng).connect(g); const m = c.createGain(); m.gain.value = 0.16; g.connect(m).connect(out); o.start(); s.start(); let was = 0;
  return (midi, gain) => { const t = c.currentTime, f = o.frequency, hz = 440 * 2 ** ((midi - 69) / 12); if (was <= 0.005 || gain <= 0.005) { f.cancelScheduledValues(t); f.setValueAtTime(hz, t); } else f.setTargetAtTime(hz, t, 0.012); g.gain.setTargetAtTime(gain, t, 0.05); was = gain; };
}
