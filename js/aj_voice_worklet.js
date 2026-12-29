// 아쟁 합성음의 신호 처리부. 브라우저에서는 AudioWorklet 안에서 돌고, 같은 파일을 Node에서 불러 잰다(src/voice/lab.mjs.txt).
// 줄: 활이 닿는 점을 사이에 둔 두 지연선(안족 쪽은 길고 현침 쪽은 짧다). 활: 붙었다 미끄러지는 마찰(쌍곡선 마찰 곡선, 이력 있음).
// 명주실의 감쇠는 두 끝 반사의 저역 필터, 울림통은 공명 20개, 켜지 않는 줄의 따라 울림은 지연선 8개, 방은 지연선 8개의 잔향이다. 녹음한 소리는 쓰지 않는다.
// 값을 정한 과정과 잰 결과는 src/voice/README.txt에 있다.
const AJ_OPEN = [43, 48, 50, 55, 60, 62, 67, 72];              // 열린 줄의 음(MIDI). 1번 줄 솔2 ~ 8번 줄 도5
const AJ_LEN = [708, 607, 537, 451, 367, 317, 243, 193];       // 현침에서 안족까지(mm). 사진에서 되짚은 어림값
const AJ_BOW = 28;                                             // 현침에서 활이 지나는 자리까지(mm)
const AJ_DEF = {
  mus: 0.8, mud: 0.3, v0: 0.5,                                 // 마찰 곡선: 붙을 때와 미끄러질 때의 마찰 계수, 꺾이는 빠르기
  stick: 0.95,                                                 // 붙어 있을 때 활털이 줄을 붙드는 정도(1이면 꼼짝 못 하게). 조금 풀어 두면 떨림이 훨씬 고르게 유지된다
  betaLo: 0.075, betaK: 0.2,                                   // 활 자리의 비율 = betaLo + betaK × (28mm ÷ 줄 길이). 1번 줄 0.083 ~ 8번 줄 0.104
  force: 0.6, forcePow: 1,                                     // 활의 힘: 연주할 수 있는 범위(최소~최대) 안의 자리(0~1). 활의 빠르기에 비례해 준다
  rel: 0.033, grow: 0.15,                                      // 활을 떼는 시간(초), 한 주기에 키울 수 있는 비율(낮은 줄일수록 천천히 자란다)
  seed0: 0.18, rasp: 2, raspT: 0.04,                           // 활을 대는 순간: 줄을 고르게 떨리는 모양으로 작게 두고 시작하고, 잠깐(0.04초) 잡음을 더한다
  fc: 1500, fcPow: 0.55, loss: 0.045, lossPow: 0.5,            // 명주실의 감쇠: 안족 쪽 반사의 저역 필터(솔2에서의 Hz)와 한 번 오갈 때 잃는 비율. 높은 음일수록 필터는 올라가고 덜 잃는다
  fcB: 5000, gB: 0.985,                                        // 현침 쪽 반사(저역 필터는 솔2에서의 Hz. 안족 쪽과 같은 지수로 올라간다)
  noise: 0.035, noiseLow: 0.6, noiseFc: 2600,                  // 마찰의 힘을 흔드는 잡음. 크면 줄의 긴 토막이 따로 울려 4~7번째 배음 사이에 잡음이 몰리므로 작게 둔다. 아주 낮은 음과 높은 음에서는 더 줄인다(noiseLow)
  hiss: 0.05, hissStick: 0.45, hissOn: 1, hissLo: 900, hissHi: 3000,   // 활털이 스치는 소리: 줄의 떨림과 따로 더하므로 떨림을 흐트러뜨리지 않는다. 줄이 미끄러지는 순간마다 세지고, 붙어 있을 때는 hissStick배. 활을 댈 때는 1 + hissOn배
  rough: 0.02, roughFc: 90,                                    // 쉰 소리: 활의 빠르기를 흔드는 느린 잡음
  flutter: 0.07, shake: 0.06,                                  // 활 빠르기의 흔들림(비율): 5Hz 아래의 느린 것과 5~25Hz의 빠른 것
  drift: 2.5, jitter: 1.2,                                     // 음높이의 흔들림(센트): 느린 것과 빠른 것
  level: [1.969, 1.954, 1.702, 1.68, 1.382, 1.328, 1.34, 1.076], tilt: -0.291,   // 줄마다의 음량 보정과, 누른 음의 반음마다 기울기(dB). 37음을 재서 맞춘 값(src/voice/calib.py.txt)
  flat: [1.669, -0.476, -0.105], flatG: 4.7,                   // 음높이 보정(센트): 상수, 줄 번호, 누른 반음 수의 계수와, 활이 약할 때 높아지는 만큼. 재서 맞춘 값
  bright: 0.5,                                                 // 밝기(0~1)
  sym: 0.02, wet: 0.3, rt: 1.15, master: 0.3,                  // 다른 줄의 따라 울림, 방의 울림(양과 길이 초), 전체 크기
};

class AjString {
  constructor(fsI, P) {
    this.fs = fsI; this.P = P; let L = 1; while (L < fsI / 55 + 16) L <<= 1;
    this.M = L - 1; this.a = new Float32Array(L); this.b = new Float32Array(L); this.seed = (P.seed || (Math.random() * 0x7fffffff) | 0) | 1;
    this.key = 0; this.kc = 1 - Math.exp(-1 / (0.004 * fsI)); this.kn = 1 - Math.exp(-2 * Math.PI * P.noiseFc / fsI); this.kl = 1 - Math.exp(-2 * Math.PI * 5 / fsI); this.nn = 1 / Math.sqrt(this.kn / (2 - this.kn) / 3); this.kh = 1 - Math.exp(-2 * Math.PI * P.hissHi / fsI); this.kg = 1 - Math.exp(-2 * Math.PI * P.hissLo / fsI); this.kp = 1 - Math.exp(-1 / (0.00025 * fsI)); this.ks = 1 - Math.exp(-2 * Math.PI * 25 / fsI);
    // 스치는 소리의 크기를 1로 맞추는 값: 두 필터를 지난 흰 잡음의 힘을 주파수마다 더해 구한다
    let e = 0; for (let i = 0; i < 512; i++) { const w = Math.PI * (i + 0.5) / 512, c = Math.cos(w), q1 = 1 - this.kh, q2 = 1 - this.kg, h1 = this.kh ** 2 / (1 - 2 * q1 * c + q1 * q1), h2 = q2 * q2 * (2 - 2 * c) / (1 - 2 * q2 * c + q2 * q2); e += h1 * h2 / 512; } this.hn = 1 / Math.sqrt(e / 3); this.sn = 1 / Math.sqrt(this.ks / 12 * 0.83); this.kr = 1 - Math.exp(-2 * Math.PI * P.roughFc / fsI); this.rn = 1 / Math.sqrt(this.kr / 12); this.ln = 1 / Math.sqrt(this.kl / 12); this.clear();
  }
  clear() { this.a.fill(0); this.b.fill(0); this.w = 0; this.la = this.lb = 0; this.stuck = true; this.vb = this.Fn = this.nz = this.rz = this.rz1 = this.lf1 = this.lf2 = this.lf3 = this.lf4 = this.hb = this.hl = this.hp = this.hg = 0; this.gS = 0; this.gT = 0; this.age = 0; this.dir = 1; this.dirS = 1; this.peak = 0; this.kill = 0; this.out = 0; this.slips = 0; }      // slips: 줄이 활에서 미끄러지기 시작한 횟수(고른 떨림이면 한 주기에 한 번). 재는 데만 쓴다
  /** k번 줄(1~8)을 midi 높이에서 dir 방향의 활로 새로 켠다 */
  start(k, midi, dir = 1) {
    const P = this.P, fs = this.fs; this.clear(); this.key = k; const i = k - 1, f = 440 * 2 ** ((midi - 69) / 12);
    this.beta = P.betaLo + P.betaK * AJ_BOW / AJ_LEN[i]; this.Db = Math.max(3, Math.round(this.beta * fs / f)); this.beta = this.Db * f / fs;
    const fr = f / 98; this.qa = Math.exp(-2 * Math.PI * Math.min(0.2 * fs, P.fc * fr ** P.fcPow) / fs); this.qb = Math.exp(-2 * Math.PI * Math.min(0.2 * fs, P.fcB * fr ** P.fcPow) / fs); this.gA = 1 - P.loss * fr ** -P.lossPow; this.epsK = Math.min(1, (f / 220) ** P.noiseLow, (392 / f) ** P.noiseLow); this.hk = Math.min(1, (f / 220) ** 0.3);   // 아주 낮은 음과 아주 높은 음은 잡음에 더 쉽게 흐트러지므로 잡음을 줄인다
    // 연주할 수 있는 힘의 범위(Schelleng의 식을 이 모델의 단위로 옮김): 최대 = 빠르기 ÷ (β × (μs − μd)), 최소 = 잃는 비율 × 빠르기 ÷ (8 × β² × (μs − μd))
    const dm = P.mus - P.mud, loss = 1 - this.gA * P.gB, fmax = 1 / (this.beta * dm), fmin = loss / (8 * this.beta * this.beta * dm); this.F0 = fmin * (fmax / fmin) ** (Array.isArray(P.force) ? P.force[i] : P.force);
    this.T0 = 1 / f; this.m1 = this.m2 = this.mT = midi; this.mRate = 0; this.gS = P.seed0; this.Dl = this.len(midi); this.lev = P.level[i] * 10 ** (P.tilt * (midi - AJ_OPEN[i]) / 20); this.amp = this.beta * this.lev;
    // 헬름홀츠 운동(줄의 꺾인 점이 한 주기에 한 번 도는 모양)의 속도 파동을 작게 넣어 둔다. 활을 대자마자 고른 소리가 난다
    const g0 = P.seed0, A = (dir < 0 ? -1 : 1) * g0 / this.beta, N = fs / f, l = this.Dl | 0, a = this.a, b = this.b, M = this.M, saw = (x) => x - Math.floor(x) - 0.5;
    for (let j = 1; j <= l + 3; j++) a[(-j) & M] = A * saw((l - j) / N + 0.5); for (let j = 1; j <= this.Db; j++) b[(-j) & M] = -A * saw(-j / N + 0.5);
    this.dir = dir < 0 ? -1 : 1; this.vb = this.dir * g0; this.gS = g0; this.hold = 1; this.Fn = this.F0 * g0 ** P.forcePow;
  }
  // 안족 쪽 지연선의 길이(표본 수): 한 주기에서 현침 쪽 길이와 두 필터의 늦음을 뺀다
  len(midi) {
    const P = this.P, k = this.key, c = P.flat[0] + P.flat[1] * k + P.flat[2] * (midi - AJ_OPEN[k - 1]) - P.flatG * (0.9 - this.gS), f = 440 * 2 ** ((midi + c / 100 - 69) / 12), w = 2 * Math.PI * f / this.fs;
    const ta = Math.atan2(this.qa * Math.sin(w), 1 - this.qa * Math.cos(w)) / w, tb = Math.atan2(this.qb * Math.sin(w), 1 - this.qb * Math.cos(w)) / w; return Math.max(3, this.fs / f - this.Db - ta - tb);
  }
  /** ival: 화면이 값을 보내는 간격(초). 그 사이를 곧은 선으로 이어 계단을 없앤다 */
  ctrl(midi, gain, dir, ival = 0.0167) { if (midi !== this.mT) { this.mRate = Math.abs(midi - this.m1) / ival; this.mT = midi; } this.gT = gain; }
  /** 표본 n개를 out에 더한다. dtb: 이 묶음의 길이(초) */
  run(out, n, dtb) {
    const P = this.P, a = this.a, b = this.b, M = this.M, Db = this.Db, mus = P.mus, mud = P.mud, v0 = P.v0, rho = P.stick, eps = P.noise * this.epsK, kc = this.kc, kn = this.kn, kl = this.kl, ka = 1 - this.qa, kb = 1 - this.qb, gA = this.gA, gB = P.gB;
    // 묶음마다: 음높이는 두 번 고르게 해서 화면이 보내는 계단을 없애고, 활의 세기는 가속에 한계를 둔다
    if (this.gS === 0 && this.peak < 1e-5) { this.m1 = this.m2 = this.mT; this.Dl = this.len(this.mT); }                 // 조용할 때 옮긴 음은 미끄러지지 않고 바로 그 높이에서 난다
    const dm = this.mRate * dtb; this.m1 += Math.max(-dm, Math.min(dm, this.mT - this.m1)); this.m2 += (this.m1 - this.m2) * (1 - Math.exp(-dtb / 0.004));
    // 활의 세기: 키울 때는 한 주기에 정한 비율까지만, 줄일 때는 곧게. 막 켠 줄은 화면의 세기가 따라올 때까지 처음 크기를 지킨다
    if (this.gT > this.gS) { this.hold = 0; this.gS = Math.min(this.gT, Math.max(this.gS, 0.02) * (1 + P.grow) ** (dtb / this.T0)); } else if (this.gT <= 0 || !this.hold) { this.hold = 0; this.gS = Math.max(this.gT, this.gS - dtb / P.rel); } const g = this.gS; this.age = g > 0 ? this.age + dtb : 0;
    const D1 = this.len(this.m2 + (this.lf2 * this.ln * P.drift + (this.lf4 - this.lf2) * this.sn * P.jitter) / 100), dD = (D1 - this.Dl) / n; let Dl = this.Dl;
    this.hg += (this.gT - this.hg) * (1 - Math.exp(-dtb / 0.014)); const hA = P.hiss * this.hk * this.hn * this.lev * this.hg * (1 + P.hissOn * Math.exp(-this.age / 0.06)), hS = P.hissStick, kh = this.kh, kg = this.kg, kp = this.kp, ks = this.ks, sh = P.shake * this.sn;
    const vT = this.dir * g, FT = this.F0 * g ** P.forcePow, amp = this.amp, fl = P.flutter * this.ln, kr = this.kr, ro = P.rough * this.rn, en = eps * this.nn * (1 + P.rasp * Math.exp(-this.age / P.raspT)), o1 = this.kill ? Math.max(0, this.out - dtb / 0.006) : Math.min(1, this.out + dtb / 0.004), dO = (o1 - this.out) / n; let og = this.out;
    let w = this.w, la = this.la, lb = this.lb, stuck = this.stuck, vb = this.vb, Fn = this.Fn, nz = this.nz, rz = this.rz, rz1 = this.rz1, lf1 = this.lf1, lf2 = this.lf2, lf3 = this.lf3, lf4 = this.lf4, hb = this.hb, hl = this.hl, hp = this.hp, seed = this.seed, pk = 0, slips = 0;
    for (let i = 0; i < n; i++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; const u = seed * 4.656612873e-10;
      nz += (u - nz) * kn; seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; const u2 = seed * 4.656612873e-10; rz1 += (u2 - rz1) * kr; rz += (rz1 - rz) * kr; lf1 += (u - lf1) * kl; lf2 += (lf1 - lf2) * kl; lf3 += (u - lf3) * ks; lf4 += (lf3 - lf4) * ks; hb += (u2 - hb) * kh; hl += (hb - hl) * kg;      // 활털의 잡음, 느린 흔들림, 스치는 소리. 흔들림의 필터는 두 번 걸러, 높은 성분이 줄의 토막을 따로 울리지 않게 한다
      vb += (vT - vb) * kc; Fn += (FT - Fn) * kc; Dl += dD;
      const Di = Dl | 0, d = Dl - Di + 1, d1 = d - 1, d2 = d - 2, d3 = d - 3, r = w - Di;         // 3차 라그랑주 보간으로 읽는다
      const vin = (-d1 * d2 * d3 * a[(r + 1) & M] + 3 * d * d2 * d3 * a[r & M] - 3 * d * d1 * d3 * a[(r - 1) & M] + d * d1 * d2 * a[(r - 2) & M]) * 0.16666666666666666;
      const vib = b[(w - Db) & M], dd = vb * (1 + fl * lf2 + sh * (lf4 - lf2) + ro * rz) - (vin + vib); let F = Fn * (1 + en * nz); if (F < 0) F = 0;
      const Fs = mus * F, ad = dd < 0 ? -dd : dd; let f;
      if (stuck && ad * rho <= Fs) f = dd * rho;
      else {                                                                                       // 미끄러짐: 마찰 곡선과 줄의 직선이 만나는 점
        const c = ad - mud * F - v0, disc = c * c - 4 * v0 * (Fs - ad), s = disc >= 0 ? 0.5 * (c + Math.sqrt(disc)) : -1;
        if (s > 0) { if (stuck) slips++; stuck = false; f = dd < 0 ? dd + s : dd - s; } else { stuck = true; f = dd * rho; }
      }
      const oa = vib + f, ob = vin + f; la += ka * (oa - la); const ra = -gA * la; a[w] = ra; lb += kb * (ob - lb); b[w] = -gB * lb;
      og += dO; hp += ((stuck ? hS : 1) - hp) * kp; const y = ((oa - ra) * amp + (hb - hl) * hA * hp) * og; out[i] += y; if (y > pk) pk = y; else if (-y > pk) pk = -y; w = (w + 1) & M;
    }
    if (Math.abs(la) < 1e-25) la = 0; if (Math.abs(lb) < 1e-25) lb = 0;
    this.w = w; this.la = la; this.lb = lb; this.stuck = stuck; this.vb = vb; this.Fn = Fn; this.nz = nz; this.rz = rz; this.rz1 = rz1; this.lf1 = lf1; this.lf2 = lf2; this.lf3 = lf3; this.lf4 = lf4; this.hb = hb; this.hl = hl; this.hp = hp; this.seed = seed; this.slips += slips; this.Dl = D1; this.peak = Math.max(pk, this.peak * 0.9); this.out = o1;
  }
}

// 울림통: 공명 20개를 나란히 더한다(대역 통과 2차 필터). 아쟁 울림통을 잰 자료를 찾지 못했다. 그래서 어느 음만 유난히 크거나 작지 않게(±5dB 안),
// 1~1.6kHz가 조금 솟고 4kHz 위로 내려가는 모양이 되도록 자리와 부호를 골랐다(src/voice/bodyfit.py.txt)
const AJ_MODES = [[98, 6.8, 0.86], [124, 6.7, -0.73], [144, 7, 0.81], [168, 8.7, -0.8], [231, 7.6, 0.74], [265, 7.6, -0.81], [334, 9.1, 0.85], [377, 8.9, -0.83], [503, 10, 0.76], [590, 9.4, -0.83], [746, 9.6, 0.98], [953, 8.2, -0.97], [1086, 6.6, 0.77], [1373, 6.9, -0.9], [1645, 6.5, 0.65], [2157, 5.7, -0.64], [2566, 5.2, -0.64], [2880, 6.1, -0.54], [3824, 5.9, 0.48], [4658, 4.7, 0.54]];
class AjBody {
  constructor(fs, bright = 0.5, modes = AJ_MODES) {
    const n = modes.length; this.n = n; this.b = new Float64Array(n); this.a1 = new Float64Array(n); this.a2 = new Float64Array(n); this.y1 = new Float64Array(n); this.y2 = new Float64Array(n); this.x1 = this.x2 = 0; this.h = 0; this.hx = 0; this.l1 = this.l2 = 0;
    modes.forEach(([f, q, g], i) => { const w = 2 * Math.PI * f / fs, al = Math.sin(w) / (2 * q), a0 = 1 + al; this.b[i] = g * al / a0; this.a1[i] = -2 * Math.cos(w) / a0; this.a2[i] = (1 - al) / a0; });
    this.kh = Math.exp(-2 * Math.PI * 70 / fs);                                                    // 아주 낮은 소리와 직류를 뺀다
    this.fs = fs; this.lx1 = this.lx2 = this.ly1 = this.ly2 = this.px1 = this.px2 = this.py1 = this.py2 = 0; this.tone(bright); this.direct = 0.2;
  }
  clear() { this.y1.fill(0); this.y2.fill(0); this.x1 = this.x2 = this.h = this.hx = this.lx1 = this.lx2 = this.ly1 = this.ly2 = this.px1 = this.px2 = this.py1 = this.py2 = 0; }
  /** 밝기 b(0~1). 0.5에서 2.6kHz 둘레를 3.5dB 올리고 8.5kHz 위를 누그러뜨린다. 높일수록 2.6kHz가 세지고 위쪽이 열린다 */
  tone(b) {
    const fs = this.fs, w = 2 * Math.PI * Math.min(8500 * 2 ** ((b - 0.5) * 1.2), 0.45 * fs) / fs, al = Math.sin(w) / 1.2, c = Math.cos(w), a0 = 1 + al; this.lb0 = (1 - c) / 2 / a0; this.la1 = -2 * c / a0; this.la2 = (1 - al) / a0;
    const v = 2 * Math.PI * Math.min(2600, 0.4 * fs) / fs, A = 10 ** ((3.5 + (b - 0.5) * 14) / 40), be = Math.sin(v) / 1.5, k = 1 + be / A; this.pb0 = (1 + be * A) / k; this.pb1 = -2 * Math.cos(v) / k; this.pb2 = (1 - be * A) / k; this.pa2 = (1 - be / A) / k;
  }
  run(x, n) {
    const N = this.n, b = this.b, a1 = this.a1, a2 = this.a2, y1 = this.y1, y2 = this.y2, kh = this.kh; let x1 = this.x1, x2 = this.x2, h = this.h, hx = this.hx, lx1 = this.lx1, lx2 = this.lx2, ly1 = this.ly1, ly2 = this.ly2, px1 = this.px1, px2 = this.px2, py1 = this.py1, py2 = this.py2; const { lb0, la1, la2, pb0, pb1, pb2, pa2 } = this;
    for (let i = 0; i < n; i++) {
      const xi = x[i], dx = xi - x2; let s = 0; for (let k = 0; k < N; k++) { const y = b[k] * dx - a1[k] * y1[k] - a2[k] * y2[k]; y2[k] = y1[k]; y1[k] = y; s += y; }
      x2 = x1; x1 = xi; h = kh * (h + xi - hx); hx = xi; const t = s + this.direct * h;
      const y = lb0 * (t + 2 * lx1 + lx2) - la1 * ly1 - la2 * ly2; lx2 = lx1; lx1 = t; ly2 = ly1; ly1 = y; const z = pb0 * y + pb1 * (px1 - py1) + pb2 * px2 - pa2 * py2; px2 = px1; px1 = y; py2 = py1; py1 = z; x[i] = z;
    }
    for (let k = 0; k < N; k++) { if (Math.abs(y1[k]) < 1e-25) y1[k] = y2[k] = 0; } if (Math.abs(ly1) < 1e-25) ly1 = ly2 = 0; if (Math.abs(py1) < 1e-25) py1 = py2 = px1 = px2 = 0; if (Math.abs(h) < 1e-25) h = 0;
    this.x1 = x1; this.x2 = x2; this.h = h; this.hx = hx; this.lx1 = lx1; this.lx2 = lx2; this.ly1 = ly1; this.ly2 = ly2; this.px1 = px1; this.px2 = px2; this.py1 = py1; this.py2 = py2;
  }
}

// 켜지 않는 줄의 따라 울림: 열린 줄 여덟 개의 높이에 맞춘 되먹임 지연선. 울림통을 거친 소리가 이 줄들을 약하게 울린다
class AjSympa {
  constructor(fs, mix) {
    this.mix = mix; this.n = 8; this.L = 1; while (this.L < fs / 90 + 8) this.L <<= 1; this.buf = AJ_OPEN.map(() => new Float32Array(this.L)); this.w = 0; this.lp = new Float64Array(8); this.kd = 1 - Math.exp(-2 * Math.PI * 2600 / fs);
    const q = 1 - this.kd; this.D = AJ_OPEN.map((m) => { const f = 440 * 2 ** ((m - 69) / 12), w = 2 * Math.PI * f / fs; return fs / f - Math.atan2(q * Math.sin(w), 1 - q * Math.cos(w)) / w; });
    this.g = AJ_OPEN.map((m, i) => 10 ** (-3 * (this.D[i] / fs) / (1.3 * (98 / (440 * 2 ** ((m - 69) / 12))) ** 0.45)));
  }
  clear() { for (const b of this.buf) b.fill(0); this.lp.fill(0); }
  run(x, n) {
    const M = this.L - 1, buf = this.buf, D = this.D, g = this.g, lp = this.lp, kd = this.kd, mix = this.mix; let w = this.w;
    for (let i = 0; i < n; i++) {
      const xi = x[i]; let s = 0;
      for (let k = 0; k < 8; k++) { const d = D[k], di = d | 0, fr = d - di, b = buf[k], y = b[(w - di) & M] * (1 - fr) + b[(w - di - 1) & M] * fr; lp[k] += kd * (y - lp[k]); const o = lp[k] * g[k]; b[w] = xi * (1 - g[k]) + o; s += o; }
      x[i] = xi + mix * s; w = (w + 1) & M;
    }
    for (let k = 0; k < 8; k++) if (Math.abs(lp[k]) < 1e-25) lp[k] = 0;
    this.w = w;
  }
}

// 방의 울림: 지연선 8개를 하다마드 행렬로 되먹인다
class AjRoom {
  constructor(fs, rt, wet) {
    const T = [0.0229, 0.0263, 0.0297, 0.0331, 0.0371, 0.0409, 0.0439, 0.0473]; this.N = 8; this.d = T.map((t) => Math.round(t * fs) | 1); this.L = 1; while (this.L < this.d[7] + 4) this.L <<= 1;
    this.buf = T.map(() => new Float32Array(this.L)); this.w = 0; this.g = this.d.map((d) => 10 ** (-3 * d / fs / rt)); this.lp = new Float64Array(8); this.kd = 1 - Math.exp(-2 * Math.PI * 3800 / fs); this.wet = wet; this.v = new Float64Array(8);
    this.pd = new Float32Array(1024); this.pn = Math.min(1000, Math.round(0.011 * fs)); this.pw = 0;
  }
  clear() { for (const b of this.buf) b.fill(0); this.lp.fill(0); this.pd.fill(0); }
  run(x, L, R, n) {
    const N = 8, M = this.L - 1, buf = this.buf, d = this.d, g = this.g, lp = this.lp, v = this.v, kd = this.kd, wet = this.wet, pd = this.pd, pn = this.pn; let w = this.w, pw = this.pw;
    for (let i = 0; i < n; i++) {
      const xi = x[i], inp = pd[(pw - pn) & 1023] * 0.35; pd[pw] = xi; pw = (pw + 1) & 1023;
      for (let k = 0; k < N; k++) { const y = buf[k][(w - d[k]) & M]; lp[k] += kd * (y - lp[k]); v[k] = lp[k] * g[k]; }
      // 하다마드 8×8(빠른 변환) ÷ √8
      let a0 = v[0] + v[1], a1 = v[0] - v[1], a2 = v[2] + v[3], a3 = v[2] - v[3], a4 = v[4] + v[5], a5 = v[4] - v[5], a6 = v[6] + v[7], a7 = v[6] - v[7];
      const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3, b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7, s = 0.35355339059327373;
      buf[0][w] = inp + (b0 + b4) * s; buf[1][w] = inp + (b1 + b5) * s; buf[2][w] = inp + (b2 + b6) * s; buf[3][w] = inp + (b3 + b7) * s; buf[4][w] = inp + (b0 - b4) * s; buf[5][w] = inp + (b1 - b5) * s; buf[6][w] = inp + (b2 - b6) * s; buf[7][w] = inp + (b3 - b7) * s;
      L[i] = xi + wet * (v[0] - v[3] + v[4] - v[7]); R[i] = xi + wet * (v[1] - v[2] + v[5] - v[6]); w = (w + 1) & M;
    }
    for (let k = 0; k < N; k++) if (Math.abs(lp[k]) < 1e-25) lp[k] = 0;
    this.w = w; this.pw = pw;
  }
}

class AjaengSynth {
  constructor(fs, opt = {}) {
    const P = (this.P = { ...AJ_DEF, ...opt }); this.fs = fs; this.os = fs < 80000 ? 2 : 1; const fsI = fs * this.os;
    this.v = [new AjString(fsI, P), new AjString(fsI, P), new AjString(fsI, P)]; this.cur = -1; this.pend = null; this.body = new AjBody(fs, P.bright); this.sym = new AjSympa(fs, P.sym); this.room = new AjRoom(fs, P.rt, P.wet);
    this.midi = 60; this.gain = 0; this.dir = 1; this.key = 0; this.last = 60; this.since = 1; this.ival = 0.0167; this.idle = 1e9; this.buf = new Float32Array(0); this.mono = new Float32Array(0);
    // 반대역 저역 필터(31탭): 안에서는 두 배 빠르게 계산하고 절반으로 줄인다
    const T = 31, c = 15, h = (this.h = new Float64Array(T)), I0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (x / 2 / k) ** 2; s += t; } return s; };
    for (let i = 0; i < T; i++) { const m = i - c, sinc = m === 0 ? 0.5 : Math.sin(Math.PI * m / 2) / (Math.PI * m); h[i] = sinc * I0(7 * Math.sqrt(1 - (m / c) ** 2)) / I0(7); }
    this.hist = new Float32Array(T - 1);
  }
  /** 듣는 사람이 고르는 값: hiss(활의 거침 0~0.15), rough(쉰 소리 0~0.07), bright(밝기 0~1), wet(방의 울림 0~0.6), sym(다른 줄의 따라 울림 0~0.06), master(크기 0~1) */
  config(o) {
    const P = this.P, top = { hiss: 0.15, rough: 0.07, bright: 1, wet: 0.6, sym: 0.06, master: 1 };
    for (const k in top) if (Number.isFinite(o[k])) P[k] = Math.max(0, Math.min(top[k], o[k])); this.room.wet = P.wet; this.sym.mix = P.sym; if (Number.isFinite(o.bright)) this.body.tone(P.bright);
  }
  /** 울리던 것을 모두 지운다. 소리 장치를 쉬게 하기 바로 전에 부른다 */
  reset() { for (const v of this.v) { v.clear(); v.key = 0; } this.cur = -1; this.hist.fill(0); this.body.clear(); this.sym.clear(); this.room.clear(); this.gain = 0; this.idle = 1e9; }
  /** midi: 음높이(소수 가능), gain: 활의 세기 0~1, dir: 활의 방향(+1 당김, −1 밂), key: 줄 번호 1~8(0이면 음높이로 짐작) */
  set(midi, gain, dir = 1, key = 0) { this.midi = midi; this.gain = Math.max(0, Math.min(1, gain)); this.dir = dir; this.key = key; }
  static guess(midi) { let k = 1; for (let i = 0; i < 8; i++) if (AJ_OPEN[i] <= midi + 0.3) k = i + 1; return k; }
  process(L, R, n) {
    const os = this.os, m = n * os, dtb = n / this.fs, v = this.v; if (this.buf.length < m + 30) { this.buf = new Float32Array(m + 30); this.mono = new Float32Array(n); }
    // 활을 새로 대거나(처음, 줄이 바뀜, 방향이 바뀜, 멈췄다 다시) 그을 때마다 가장 조용한 목소리로 새로 켠다. 켜던 목소리는 활을 떼어 저절로 잦아들게 둔다
    let cur = this.cur >= 0 ? v[this.cur] : null; const dir = this.dir < 0 ? -1 : 1, key = this.key || (cur && Math.abs(this.midi - cur.mT) < 2.6 ? cur.key : AjaengSynth.guess(this.midi));
    if (this.gain > 0.001 && (!cur || cur.key !== key || cur.dir !== dir || cur.gS === 0)) {
      if (cur) cur.ctrl(cur.mT, 0);
      let o = null; for (const s of v) if (s !== cur && (!o || s.peak * s.out < o.peak * o.out)) o = s;
      if (o.key && o.peak > 2e-4 && o.out > 0) o.kill = 1;                                          // 아직 울리는 목소리는 6ms 동안 줄인 뒤에 쓴다
      else { o.start(key, this.midi, dir); this.cur = v.indexOf(o); cur = o; }
    }
    if (this.midi !== this.last) { if (this.since < 0.2) this.ival += (Math.max(0.008, Math.min(0.05, this.since)) - this.ival) * 0.25; this.since = 0; this.last = this.midi; } this.since += dtb;
    if (cur) { if (cur.key === key && cur.dir === dir) cur.ctrl(this.midi, this.gain, dir, this.ival); else cur.ctrl(cur.mT, 0, cur.dir); }
    const busy = this.gain > 0.001 || v.some((s) => s.peak > 1e-6 || s.gS > 0); this.idle = busy ? 0 : this.idle + dtb;
    if (this.idle > this.P.rt * 1.6 + 0.5) { L.fill(0, 0, n); if (R !== L) R.fill(0, 0, n); return false; }                // 조용하면 계산하지 않는다
    const buf = this.buf, T = 30, mono = this.mono; buf.set(this.hist); buf.fill(0, T, T + m);
    for (const s of v) if (s.key && (s.peak > 1e-7 || s.gS > 0 || s.gT > 0)) s.run(buf.subarray(T), m, dtb); else s.peak = 0;
    if (os === 2) { const h = this.h; for (let i = 0; i < n; i++) { const c = 2 * i + 15; let y = 0.5 * buf[c]; for (let j = 1; j <= 15; j += 2) y += h[15 + j] * (buf[c - j] + buf[c + j]); mono[i] = y; } this.hist.set(buf.subarray(m, m + T)); }
    else { for (let i = 0; i < n; i++) mono[i] = buf[T + i]; }
    this.body.run(mono, n); this.sym.run(mono, n); const g = this.P.master; for (let i = 0; i < n; i++) mono[i] *= g;
    this.room.run(mono, L, R, n);
    for (let i = 0; i < n; i++) { let x = L[i]; if (x > 0.6) L[i] = 0.6 + 0.4 * Math.tanh((x - 0.6) * 2.5); else if (x < -0.6) L[i] = -0.6 + 0.4 * Math.tanh((x + 0.6) * 2.5); x = R[i]; if (x > 0.6) R[i] = 0.6 + 0.4 * Math.tanh((x - 0.6) * 2.5); else if (x < -0.6) R[i] = -0.6 + 0.4 * Math.tanh((x + 0.6) * 2.5); }   // 넘치는 꼭대기만 부드럽게 누른다
    return true;
  }
}

if (typeof registerProcessor === "function") {
  registerProcessor("ajaeng-voice", class extends AudioWorkletProcessor {
    static get parameterDescriptors() { return [["midi", 60, 20, 100], ["gain", 0, 0, 1], ["dir", 1, -1, 1], ["key", 0, 0, 8]].map(([name, defaultValue, minValue, maxValue]) => ({ name, defaultValue, minValue, maxValue, automationRate: "k-rate" })); }
    constructor(o) { super(); this.s = new AjaengSynth(sampleRate, o?.processorOptions || {}); this.port.onmessage = (e) => { const d = e.data || {}; if (d.reset) this.s.reset(); else this.s.config(d); }; }
    process(_, outs, p) { const o = outs[0], L = o[0], R = o[1] || L; this.s.set(p.midi[0], p.gain[0], p.dir[0], Math.round(p.key[0])); this.s.process(L, R, L.length); return true; }
  });
}
if (typeof globalThis.__AJ_LAB__ === "object") Object.assign(globalThis.__AJ_LAB__, { AjaengSynth, AjString, AjBody, AjSympa, AjRoom, AJ_DEF, AJ_OPEN, AJ_MODES });
