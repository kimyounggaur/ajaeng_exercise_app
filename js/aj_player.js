// 아쟁(산조아쟁 8현)을 켜는 두 손을 three.js에서 쓰는 모듈입니다. AJ_Player_App.glb와 같은 폴더에 두세요.
//
//   import { loadAjaeng } from './aj_player.js';
//   const player = await loadAjaeng('AJ_Player_App.glb');
//   scene.add(player.object);
//   player.note('미4');                                      // 그 음으로 손을 옮기고 활을 긋습니다
//   player.note('미4', { ornament: '농현' });                 // '농현' '추성' '퇴성'
//   player.sequence(['도4', '레4', '미4'], { beat: 1, onNote: (이름) => 소리내기(이름) });
//   매 화면: player.tick(지난 초);
//
// 음 이름은 '솔2'부터 '솔5'까지 22개이고, player.names에 낮은 음부터 들어 있습니다.
// 반음 15개는 player.sharps에 있습니다. '도♯4'처럼 적고, '도#4'로 적어도 됩니다.
// 단위는 m입니다. 연주자의 오른쪽이 +X, 위가 +Y, 연주자 쪽이 +Z입니다.
// 지금 나는 음의 높이는 player.hz와 player.midi, 세기(0~1)는 player.gain에서 읽습니다.
import { Group, Matrix4, Quaternion, ShaderChunk, Vector2, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** src: 주소(문자열)나 ArrayBuffer. soft: 살에 빛이 스미고 눌린 손끝의 핏기가 빠지는 효과, shadow: 그림자, tilt: 머리 쪽이 들린 실제 놓임새(10도) */
export async function loadAjaeng(src, { loader = new GLTFLoader(), soft = true, shadow = true, tilt = true } = {}) {
  return new AjaengPlayer(typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, ''), { soft, shadow, tilt });
}

const LO = 0.105, HI = 0.275, CROSS = 0.26, TOP = 7.5, LONG = 3.6, REST = 0.55, ACC = 1.6, BACK = 0.4, FULL = 0.06, ONE = new Vector3(1, 1, 1);      // 활을 쓰는 범위(m), 활이 옆줄로 기우는 시간(초), 가장 많이 올리는 반음 수, 시김새 한 번과 쉬는 시간(초), 활이 빨라지고 느려지는 정도(m/s²), 곡의 첫 음 앞에서 활을 되가져오는 빠르기(m/s), 소리가 약해지지 않게 음 1초에 남겨 두는 활의 길이(m)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (t, a = 0, b = 1) => { const u = clamp((t - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const sharp = (s) => (typeof s === 'string' ? s.replace('#', '♯') : s);      // '도#4'로 적어도 '도♯4'로 읽는다
const PARTS = { 왼손: /^LeftHand_/, 오른손: /^RightHand_/, 활: /^Bow$/, 악기: /^(Body|Bridges|String_\d)$/, 안족: /^(Bridges|AnjokCord)$/, 줄: /^String_\d$/ };

export class AjaengPlayer {
  #baseDepth;
  #dirty = true;
  constructor(gltf, { soft = true, shadow = true, tilt = true } = {}) {
    const D = gltf.asset?.extras?.ajaeng; if (!D) throw new Error('AJ_Player_App.glb가 아닙니다');
    this.object = new Group(); this.object.name = 'Ajaeng'; this.object.add(gltf.scene); if (tilt) gltf.scene.rotation.z = Math.PI / 18;
    this.notes = new Map(D.notes.map((n) => [n.name, n])); this.names = D.notes.filter((n) => !n.sharp).map((n) => n.name); this.sharps = D.notes.filter((n) => n.sharp).map((n) => n.name); this.animations = gltf.animations; this.motion = new Motion(D); this.open = D.open; this.#baseDepth = new Map(D.notes.map((n) => [n.name, this.motion.depth(n.string, n.semis)]));
    const get = (n) => gltf.scene.getObjectByName(n), J = D.left, G = D.right, mat = (o) => new Matrix4().compose(new Vector3(...o.t), new Quaternion(...o.q), ONE), replaced = new Set(); this.get = get; this.press = { left: { value: 0 }, right: { value: 0.42 } };
    this.object.traverse((o) => {
      if (!o.isMesh) return; const m = o.material, fade = o.name.endsWith('_arm'); o.frustumCulled = false; o.castShadow = shadow && !fade && !o.name.endsWith('_nails'); o.receiveShadow = shadow; for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      if (/Hand_/.test(o.name)) { const g = o.geometry, a = g.getAttribute('_pack'); if (a) { g.setAttribute('aPack', a); g.deleteAttribute('_pack'); if (soft) { const sm = softSkin(m.clone(), o.name[0] === 'L' ? this.press.left : this.press.right); if (sm !== m) { replaced.add(m); o.material = sm; } } } }
    });
    this.strings = []; this.keys = []; for (let k = 1; k <= 8; k++) { const s = get('String_' + k), p = get('Press_' + k); replaced.add(s.material); s.material = thinLine(s, D.radii[k - 1]); this.strings.push(s); this.keys.push({ node: p, y: J.strings[k - 1].p[1] }); }
    const active = new Set(); this.object.traverse((o) => { if (!o.isMesh) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) active.add(m); }); for (const m of replaced) if (m && !active.has(m)) m.dispose();
    this.bones = { left: get('LeftHand'), wrist: get('L_wrist'), fingers: J.joints.map((n) => get('L_' + n)), skin: get('LeftHand_mesh'), fore: mat(J.fore), at: new Vector3(...J.wristT), right: get('RightHand'), rWrist: get('R_wrist'), rFore: mat(G.fore), rAt: new Vector3(...G.wristT), rTurn: new Quaternion(...G.wristQ), grip: mat(G.grip), bow: get('Bow'), hair: get('BowHair') };
    const n = this.notes.get('미4'); this.state = { name: '미4', ornament: '', rate: 4, width: 3, k: n.string, h: this.#baseDepth.get('미4'), angle: G.tilt[n.string - 1], S: 0.16 + G.arc[n.string - 1], v: 0, dir: 1, drawing: false, t: 0, was: 99, room: 0.1, long: LONG, move: null, mt: 0, speed: 1, mute: false, cross: null, next: null };
    this.list = null; this.clock = 0; this.midi = n.midi; this.hz = n.hz; this.gain = 0; this.contact = n.string; this.tick(0);
  }
  // ---- 연주
  /** 그 음으로 손을 옮기고 활을 긋는다. ornament: '농현' '추성' '퇴성', width: 농현의 폭(반음 수), rate: 1초에 떠는 횟수, bow: false면 활을 긋지 않고 자세만 잡는다, now: true면 옮기는 모습 없이 바로 바뀐다 */
  note(name, { ornament = '', width = 3, rate = 4, bow = true, now = false } = {}) { this.list = null; this.state.drawing = bow; this.#dirty = true; this.#go(sharp(name), { ornament, width, rate, now, long: LONG }); return this; }
  /** 여러 음을 이어 켠다. list에는 '도4'나 { note: '도4', beats: 2, ornament: '농현' }을 넣고, 쉼표는 '쉼'이나 { rest: true, beats: 1 }로 적는다. beat: 한 박의 길이(초). onNote(이름, 몇째)는 음이 나는 순간에 부른다 */
  // 곡: 모든 음에 bow(1 당김, -1 밂)를 적으면 그 방향대로만 긋는다. lead: 첫 음 앞에 두는 시간(초, 예비 박). 이때 손과 활은 첫 음의 자리로 먼저 간다
  sequence(list, { beat = 1, onNote, onEnd, soon = false, lead = 0 } = {}) {
    let t = 0; const L = list.map((x) => { const o = typeof x === 'string' ? (x === '쉼' ? { rest: true } : { note: sharp(x) }) : { ...x, note: sharp(x.note) }; if (!o.rest && !this.notes.has(o.note)) throw new Error('없는 음: ' + o.note); const long = (o.beats ?? 1) * beat, r = { ...o, at: t, long }; t += long; return r; });
    const wasHere = soon && !L[0]?.rest && this.state.name === L[0]?.note && !this.state.move;
    const a0 = L[0], song = !!L.length && L.every((x) => x.rest || x.bow);
    if (song) { this.state.next = null; this.list = { L, i: -1, called: -1, turned: -1, end: t, t: 0, onNote, onEnd, song }; this.list.t = -Math.max(lead, a0.rest ? 0.2 : this.#early(a0)); this.#dirty = true; return this; }
    this.state.move = null; this.state.cross = null; this.state.next = null;
    this.list = { L, i: -1, called: -1, end: t, t: 0, onNote, onEnd }; const a = L.find((x) => !x.rest); this.list.t = wasHere ? -0.08 : a && a === L[0] ? -Math.max(0.35, this.#plan(a).sound + 0.05) : -0.2; this.#dirty = true; return this;
  }
  /** 활을 긋거나 멈춘다 */
  bow(on = true) { this.state.drawing = on; this.#dirty = true; return this; }
  /** 이어 켜기를 그만두고 활을 멈춘다 */
  stop() { this.list = null; this.state.drawing = false; this.state.next = null; this.#dirty = true; return this; }
  /** 그 음에서 할 수 있는 시김새인지. 줄을 더 누를 여유가 없는 음에서는 추성을 할 수 없다 */
  can(name, ornament) { const n = this.notes.get(sharp(name)); return !!n && (ornament !== '추성' || n.semis + 2 <= TOP); }
  /** 이어 켜기에서 지금 몇 초인지. 첫 음이 나는 때가 0이고 그 앞은 음수다. 이어 켜는 중이 아니면 null */
  get time() { return this.list ? this.list.t : null; }
  /** 활이 지금 음의 줄이나 바로 앞 음의 줄에 닿아 있는지. 줄을 건너가며 사이의 줄을 스칠 때는 거짓이다 */
  get sounding() { return this.contact === this.notes.get(this.state.name).string || this.contact === this.state.last; }
  /** 지금 음의 이름 */
  get name() { return this.state.name; }
  get busy() { return !!(this.list || this.state.move || this.state.cross || this.state.drawing || Math.abs(this.state.v) > 1e-4); }

  // ---- 보기
  /** 부위를 켜고 끈다: '왼손' '오른손' '활' '악기' '안족' '줄' */
  show(part, on = true) { const re = PARTS[part]; if (!re) throw new Error('없는 부위: ' + part); this.object.traverse((o) => { if (re.test(o.name)) o.visible = on; }); return this; }
  /** 손끝을 가까이 볼 때 앞을 가리는 다른 줄과 안족을 숨긴다. false면 모두 다시 보인다 */
  solo(on = true) { const k = this.notes.get(this.state.name).string; this.strings.forEach((s, i) => (s.visible = !on || i === k - 1)); this.get('Bridges').visible = this.get('AnjokCord').visible = !on; return this; }
  /** 화면에 맞는 카메라 자리. view: '전체' '두 손' '왼손' '손끝' '활' '연주자'. 돌려준 position과 target을 카메라와 OrbitControls에 넣는다. names: '왼손'에서 이 음들의 줄이 모두 보이게 넓게 잡는다(곡 연습) */
  view(view, camera, names) {
    const n = this.notes.get(this.state.name), p = this.motion.L[n.string - 1].p, m = this.get('Ajaeng8'), P = (x, y, z) => m.localToWorld(new Vector3(x, y, z)), at = (dy, dz) => P(p[0], p[1] - n.depth_mm / 1000 + dy, p[2] + dz), hold = () => this.bones.bow.getWorldPosition(new Vector3()).add(new Vector3(0.004, 0.01, 0.012)), side = { 2: [0, 0.3, -1], 8: [0.4, 0.3, -0.87] }[n.string]; this.object.updateWorldMatrix(true, true);
    if (names && view === '왼손') { const q = names.map((x) => this.motion.L[this.notes.get(sharp(x)).string - 1].p), mid = (i) => (Math.min(...q.map((v) => v[i])) + Math.max(...q.map((v) => v[i]))) / 2, wide = Math.max(...q.map((v) => v[0])) - Math.min(...q.map((v) => v[0])), target = P(mid(0), mid(1) + 0.04, mid(2) + 0.012), d = Math.max((0.25 + wide) / camera.aspect, 0.165 + 0.35 * wide) / 2 / Math.tan((camera.fov * Math.PI) / 360); return { target, position: target.clone().addScaledVector(new Vector3(0.32, 0.36, -1.15).transformDirection(this.object.matrixWorld), d) }; }
    const V = { 전체: () => [P(-0.52, -0.005, 0), [-0.24, 0.3, -0.93], 1.42, 0.7], '두 손': () => [P(-0.395, 0.05, 0.05), [-0.3, 0.5, -1.75], 1.14, 0.5], 왼손: () => [at(0.05, 0.012), side ?? [0.32, 0.36, -1.15], 0.25, 0.165], 손끝: () => [at(0.011, 0.006), [0.56, 0.21, -0.8], 0.078, 0.056], 활: () => [hold(), [-1, 0.25, -0.35], 0.25, 0.14], 연주자: () => [P(-0.385, 0.02, 0.06), [-0.03, 1.12, 0.24], 1.14, 0.56] }[view]; if (!V) throw new Error('없는 화면: ' + view);
    const [target, dir, w, h] = V(), d = Math.max(w / camera.aspect, h) / 2 / Math.tan((camera.fov * Math.PI) / 360); return { target, position: target.clone().addScaledVector(new Vector3(...dir).transformDirection(this.object.matrixWorld), d) };
  }

  // ---- 흐름
  /** 지난 시간(초)만큼 흐르게 한다. 매 화면에서 한 번 부른다. 느리게 보려면 0.5를 곱해 넘긴다. 바뀌는 것이 있으면 true */
  tick(dt) {
    dt = clamp(dt, 0, 1); const s = this.state, M = this.motion, was = this.busy;
    if (dt > 0 && !was && !this.#dirty) return false;
    this.#dirty = false;
    const n = Math.ceil(dt * 30) || 1; let e = null; for (let i = 0; i < n; i++) e = this.#advance(dt / n);      // 화면이 느린 기기에서도 시간이 어긋나지 않게 잘게 나눠 흐르게 한다
    if (!this.busy) { s.v = 0; this.gain = 0; }
    this.#left(e || M.at(s.k, s.h), s.k, s.h); this.#right(s.angle, s.S); const j = this.contact - 1;
    this.strings.forEach((o, i) => (o.morphTargetInfluences[0] = i === j ? 0.85 * this.gain * Math.sin(this.clock * 110) : 0)); return was || this.busy || dt === 0;
  }
  #advance(dt) {
    this.clock += dt; const s = this.state, M = this.motion; if (this.list) this.#follow(dt); let e = null;
    if (s.move) {
      s.mt += dt * s.speed; const m = s.move;
      if (s.mt >= m.D) { s.k = m.k2; s.h = m.h2; s.move = null; s.t = 0; if (s.next) { const [a, b] = s.next; s.next = null; this.#go(a, b); } } else if (s.mt >= 0) ({ e, k: s.k, h: s.h } = M.moving(m, s.mt));
    }
    const n = this.notes.get(s.name); if (!s.move) { if (s.ornament) { s.t += s.drawing ? dt : 0; if (!this.list) s.t %= LONG + REST; s.h = M.depth(s.k, n.semis + this.#bend(n.semis, s)); } else { s.t += dt; s.h = this.#baseDepth.get(s.name); } }
    // 활: 음마다 방향을 바꾸고, 끝에 닿으면 되돌아온다
    if (s.cross) { const c = s.cross; c.t += dt * s.speed; const u = smooth((c.t - c.from) / (c.len ?? CROSS)); s.angle = c.a + (c.b - c.a) * u; s.S += c.shift * (u - c.done); c.done = u; if (u >= 1) s.cross = null; }
    const d = s.S - M.R.arc[n.string - 1], once = s.ornament && !this.list, quiet = this.list && (this.list.t < 0 || this.list.L[this.list.song ? this.list.turned : this.list.i]?.rest);
    if (once && !s.move && s.t < s.was) { const up = HI - d > d - LO; s.dir = up ? 1 : -1; s.room = Math.max(0.02, up ? HI - d : d - LO); } s.was = s.move ? 99 : s.t;                 // 시김새는 활 한 번에 담는다
    const end = !s.cross && (d > HI - 0.004 ? 1 : d < LO + 0.004 ? -1 : 0), song = !!this.list?.song; if (end && !song) s.dir = -end;
    const V = !s.drawing || quiet || (song && end === s.dir) ? 0 : this.list ? s.pace : once ? Math.min(0.06, s.room / (LONG + 0.15)) : 0.075; s.v += clamp(V * s.dir - s.v, -ACC * dt, ACC * dt); s.S += s.v * dt;
    // 지금 나는 음: 활이 닿은 줄의 높이에, 그 줄이 눌린 만큼을 더한다
    const j = (this.contact = M.contact(s.angle) + 1); this.midi = this.open[j - 1] + (j === s.k ? M.semis(j, s.h) : 0); this.hz = 440 * 2 ** ((this.midi - 69) / 12); this.gain = clamp(Math.abs(s.v) / 0.05, 0, 1) * (s.move && s.mute ? 0 : 1) * (once && s.t > LONG ? 0 : 1); return e;
  }
  dispose() { const geos = new Set(), mats = new Set(), texs = new Set(); this.object.traverse((o) => { if (!o.isMesh) return; if (o.geometry && !geos.has(o.geometry)) { geos.add(o.geometry); o.geometry.dispose(); } o.skeleton?.dispose(); for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if (!m || mats.has(m)) continue; mats.add(m); for (const v of Object.values(m)) if (v?.isTexture && !texs.has(v)) { texs.add(v); v.dispose(); } m.dispose(); } }); this.object.removeFromParent(); }

  // 다음 음으로 옮기는 차례. x: { note, ornament, width, rate, long }
  #plan(x) { const n = this.notes.get(x.note), s = this.state, a = this.#first(n.semis, x), m = this.motion.change(s.k, s.h, n.string, this.motion.depth(n.string, a)); return { m, n, ...this.motion.plan(m) }; }
  #first(semis, x) { return semis + (x.ornament ? ornament(semis, x.ornament, 0, x) : 0); }
  // 시김새를 되풀이할 때는 끝난 자리에서 처음 자리로 부드럽게 돌아온다
  #bend(semis, s) { if (this.list) return ornament(semis, s.ornament, s.t, s); const z = ornament(semis, s.ornament, 0, s), y = ornament(semis, s.ornament, LONG, s); return s.t < LONG ? ornament(semis, s.ornament, s.t, s) : y + (z - y) * smooth((s.t - LONG) / (REST * 0.6)); }
  #go(name, o) {
    const s = this.state, n = this.notes.get(name); if (!n) throw new Error('없는 음: ' + name); const x = { note: name, ornament: o.ornament && this.can(name, o.ornament) ? o.ornament : '', width: o.width ?? 3, rate: o.rate ?? 4, long: o.long };
    if (o.now) { Object.assign(s, { name, ornament: x.ornament, width: x.width, rate: x.rate, long: x.long, k: n.string, h: this.motion.depth(n.string, this.#first(n.semis, x)), angle: this.motion.R.tilt[n.string - 1], S: s.S - this.motion.R.arc[this.notes.get(s.name).string - 1] + this.motion.R.arc[n.string - 1], v: s.drawing ? s.v : 0, move: null, cross: null, next: null, t: 0, was: 99 }); this.#dirty = true; this.tick(0); return; }
    if (s.move) { s.next = [name, o]; return; } const p = this.#plan(x), a = this.motion.R.arc[n.string - 1]; s.last = this.notes.get(s.name).string; Object.assign(s, { name, ornament: x.ornament, width: x.width, rate: x.rate, long: x.long, move: p.m, mt: -p.wait, mute: p.mute, speed: o.speed || 1, t: 0 });
    if (p.m.k1 !== n.string) { const S1 = clamp(s.S, LO + a, HI + a); s.cross = { t: 0, from: p.cross, a: s.angle, b: this.motion.R.tilt[n.string - 1], shift: S1 - s.S, done: 0 }; }
    if (o.bow) { this.#carry(o, p, a); return; }      // 곡: 방향과 빠르기는 #turn이 정한다
    // 활의 방향과 빠르기: 번갈아 긋되, 남은 활이 모자라면 넉넉한 쪽으로 긋는다
    s.dir = -s.dir; const d = clamp(s.S + (s.cross?.shift || 0) - a, LO, HI), room = (q) => (q > 0 ? HI - d : d - LO), want = Math.min(0.3, 0.155 / x.long) * x.long; if (room(s.dir) < want * 0.5 && room(-s.dir) > room(s.dir)) s.dir = -s.dir; s.pace = clamp(Math.min(want, room(s.dir) - 0.006) / x.long, 0.03, 0.3);      // 활의 끝에서 4mm를 남기고 되돌아오므로, 음이 끝나기 전에 되돌지 않게 그만큼 덜 긋는다
  }
  #follow(dt) {
    const q = this.list, s = this.state; q.t += dt; const x = q.L[q.i + 1]; if (q.song) this.#turn(q);
    if (x && q.song && q.i < 0 && !x.rest) { if (!s.move) { q.i++; s.drawing = true; this.#go(x.note, { ...x, first: true }); } }      // 곡의 첫 음: 예비 박 동안 자리를 먼저 잡는다
    else if (x) {
      if (x.rest) { if (q.t >= x.at) q.i++; }
      else if (!s.move) { const p = this.#plan(x), had = q.i >= 0 ? q.L[q.i].long : 9, speed = Math.max(1, p.sound / (0.7 * had)); if (q.t >= x.at - p.sound / speed) { q.i++; s.drawing = true; this.#go(x.note, { ...x, speed }); } }      // 음이 나야 할 때보다 그만큼 먼저 움직인다
    }
    while (q.called < q.i && q.t >= q.L[q.called + 1].at) { q.called++; const y = q.L[q.called]; if (!y.rest) q.onNote?.(y.note, q.called); if (this.list !== q) return; }
    if (q.t >= q.end && q.called === q.L.length - 1) { this.list = null; s.drawing = false; s.ornament = ''; q.onEnd?.(); }
  }
  // 곡의 활: 음이 바뀌는 바로 그때 활의 빠르기가 0이 되도록 조금 먼저 늦추고, 적힌 방향으로 긋기 시작한다. 손이 먼저 움직여도 활은 앞 음을 끝까지 켠다
  #turn(q) {
    const s = this.state, y = q.L[q.turned + 1]; if (!y || q.t < y.at - Math.abs(s.v) / ACC) return; q.turned++; if (y.rest) return;
    const d = clamp(s.S + (s.cross ? s.cross.shift * (1 - s.cross.done) : 0) - this.motion.R.arc[this.notes.get(y.note).string - 1], LO, HI), room = (y.bow > 0 ? HI - d : d - LO) - 0.006;
    // 짧은 음 다음에 긴 음이 오면(미:1.5 레:0.5 레:2) 짧은 음에서 활을 조금밖에 못 되돌린다. 그만큼 지금 음에서 활을 남겨 둔다
    const z = q.L[q.turned + 1], w = q.L[q.turned + 2], keep = z && w && !z.rest && !w.rest ? Math.max(0, Math.min(0.155, FULL * w.long) - Math.min(0.155, 0.3 * z.long, 0.4 * z.long ** 2)) : 0;
    s.dir = y.bow; s.pace = clamp(Math.min(0.155, 0.3 * y.long, Math.max(room - keep, Math.min(room, FULL * y.long))) / y.long, 0.02, 0.3);
  }
  // 곡에서 활이 줄을 건너가는 동안의 자리. 첫 음 앞에서는 그 방향의 처음 자리로 되가져오고, 그 뒤로는 다음에 그을 쪽에 활이 더 남는 자리로 옮긴다
  #carry(o, p, a) {
    const s = this.state, b = this.motion.R.tilt[this.notes.get(s.name).string - 1], from = p.cross ?? 0; let S1, len = CROSS;
    if (o.first) { S1 = (o.bow > 0 ? LO + 0.006 : HI - 0.006) + a; len = Math.max(CROSS, Math.abs(S1 - s.S) / BACK); }
    else { if (p.m.k1 === p.m.k2) return; const left = Math.max(0, o.at - this.list.t), go = s.v * left - (s.v * Math.abs(s.v)) / (2 * ACC), e = s.S + go, d0 = e - a, d1 = e - this.motion.R.arc[p.m.k1 - 1]; S1 = clamp(o.bow > 0 ? Math.min(d0, d1) : Math.max(d0, d1), LO, HI) + a - go; }
    s.cross = { t: 0, from, a: s.angle, b, shift: S1 - s.S, done: 0, len };
  }
  // 곡의 첫 음 앞에 두어야 하는 시간: 하던 움직임을 마치고, 손을 옮기고, 활을 되가져오는 데 드는 시간
  #early(a) {
    const s = this.state, M = this.motion, n = this.notes.get(a.note), w = s.move, m = M.change(w ? w.k2 : s.k, w ? w.h2 : s.h, n.string, M.depth(n.string, n.semis)), p = M.plan(m), S1 = (a.bow > 0 ? LO + 0.006 : HI - 0.006) + M.R.arc[n.string - 1];
    return Math.max(0.35, (w ? (w.D - s.mt) / s.speed : 0) + Math.max(m.D + p.wait, (p.cross ?? 0) + Math.max(CROSS, (Math.abs(S1 - s.S) + 0.02) / BACK)) + 0.05);
  }
  // ---- 계산한 값을 뼈에 옮긴다. 손목 관절이 정한 자리에 오도록 손 묶음을 놓는다
  #place(node, hand, fore, t, q) { B4.compose(t, q, ONE).premultiply(fore).invert(); hand.multiply(B4).decompose(node.position, node.quaternion, V2); }
  #left(e, k, h) {
    const b = this.bones; b.wrist.quaternion.fromArray(e.w); e.f.forEach((q, i) => b.fingers[i].quaternion.fromArray(q)); this.#place(b.left, A4.compose(V1.fromArray(e.pos), Q1.fromArray(e.q), ONE), b.fore, b.at, b.wrist.quaternion);
    this.press.left.value = e.lv; const w = b.skin.morphTargetInfluences; for (let i = 0; i < w.length; i++) w[i] = e.c[i]; this.keys.forEach((p, i) => (p.node.position.y = p.y - (i === k - 1 ? h : 0)));
  }
  #right(angle, S) {
    const M = this.motion, b = this.bones, p = M.bow(angle, S), [x, y] = M.bend(angle, S), l = Math.hypot(x, y); b.bow.position.fromArray(p.pos); b.bow.quaternion.fromArray(p.q); M.hair(angle, S, b.hair.morphTargetInfluences);
    b.rWrist.quaternion.copy(b.rTurn).multiply(Q1.setFromAxisAngle(V1.set(l ? x / l : 1, l ? y / l : 0, 0), (l * Math.PI) / 180)); this.#place(b.right, A4.compose(b.bow.position, b.bow.quaternion, ONE).multiply(b.grip), b.rFore, b.rAt, b.rWrist.quaternion);
  }
}
const A4 = new Matrix4(), B4 = new Matrix4(), V1 = new Vector3(), V2 = new Vector3(), Q1 = new Quaternion();

/** 시김새가 본음에서 벗어난 반음 수. semis: 열린 줄에서 올린 반음 수, t: 음이 난 뒤 흐른 초, long: 음의 길이(초) */
export function ornament(semis, kind, t, { width = 3, rate = 4, long = LONG } = {}) {
  const q = Math.min(1, long / LONG), late = Math.max(0, long - LONG);
  if (kind === '농현') {
    const a = 0.55 * q, b = 1.1 * q, c = long - 0.6 * q, d = long - 0.15 * q; if (t <= a) return 0; let lo = semis ? -width / 2 : 0, hi = semis ? width / 2 : width; if (semis + hi > TOP) { lo -= semis + hi - TOP; hi = TOP - semis; } if (semis + lo < 0) lo = -semis;      // 열린 줄보다 낮게는 떨 수 없다
    const g = smooth(t, a, b) * (1 - smooth(t, c, d)), w = 2 * Math.PI * rate * (t - a); return g * (lo + (hi - lo) * (semis ? 0.5 + 0.5 * Math.sin(w) : (1 - Math.cos(w)) / 2));      // 열린 줄은 본음 위로만, 누른 음은 위아래로 떤다
  }
  if (kind === '추성') return 2 * smooth(t, 1.5 * q + late, 2.5 * q + late);                                                      // 끝에서 한 음 위로 밀어 올린다
  if (kind === '퇴성') return semis >= 2 ? -2 * smooth(t, 1.5 * q + late, 2.5 * q + late) : 2 * (1 - smooth(t, 1.1 * q, 2.1 * q));      // 끝에서 한 음 아래로 흘려 내린다. 열린 줄은 누른 채 시작해 본음으로 내려온다
  throw new Error('없는 시김새: ' + kind);
}

// ---- 두 손의 자리 계산. 자세 표는 GLB 안에 들어 있다
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
function turn(a, b, t) { let d = 0, l = 0; for (let i = 0; i < 4; i++) d += a[i] * b[i]; const s = d < 0 ? -t : t, o = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) { o[i] = a[i] * (1 - t) + b[i] * s; l += o[i] * o[i]; } l = Math.sqrt(l); return o.map((x) => x / l); }
const between = (a, b, t) => ({ pos: mix(a.pos, b.pos, t), q: turn(a.q, b.q, t), w: turn(a.w, b.w, t), f: a.f.map((x, i) => turn(x, b.f[i], t)), c: mix(a.c, b.c, t), lv: a.lv + (b.lv - a.lv) * t });
class Motion {
  constructor(D) { this.L = D.left.strings; this.R = D.right; this.lift = D.lift; this.S = D.strings; }
  // 줄을 누른 깊이(m) → 올라간 반음 수. 누른 만큼 늘어난 줄의 길이에서 구한다
  semis(k, h) { const s = this.S[k - 1], L = (a, b, c, d) => Math.hypot(a - c, b - d), y = s.y0 - h; return 6 * Math.log2(1 + (L(s.b, s.t, s.x0, y) + L(s.x0, y, s.xe, s.e) - L(s.b, s.t, s.xe, s.e)) / (s.stretch * s.total)); }
  depth(k, n) { if (n <= 0) return 0; let lo = 0, hi = 0.15; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (this.semis(k, m) < n) lo = m; else hi = m; } return (lo + hi) / 2; }
  // k번 줄을 h만큼 누른 왼손
  at(k, h) { const s = this.L[k - 1], H = s.h, n = H.length; h = clamp(h, 0, H[n - 1]); let i = 0; while (i < n - 2 && h > H[i + 1]) i++; const g = (j) => ({ pos: s.pos[j], q: s.q[j], w: s.w[j], f: s.f[j], c: s.c[j], lv: s.lv[j] }), o = between(g(i), g(i + 1), (h - H[i]) / (H[i + 1] - H[i])); o.pos = [o.pos[0] + s.p[0], o.pos[1] + s.p[1] - h, o.pos[2] + s.p[2]]; return o; }
  travel(a, b, t) { const o = between(this.at(a, 0), this.at(b, 0), smooth(t, 0.06, 0.94)); o.pos[1] += this.lift[`${a}-${b}`] * Math.max(0, Math.sin(Math.PI * t)) ** 0.8; return o; }
  // 음을 바꾸는 데 걸리는 시간: 놓기(A), 들어서 옮기기(B), 누르기(C)
  change(k1, h1, k2, h2) { if (k1 === k2) { const D = 0.12 + 2.5 * Math.abs(h2 - h1); return { k1, h1, k2, h2, D, A: 0, B: 0, C: D }; } const p = this.L[k1 - 1].p, q = this.L[k2 - 1].p, A = h1 > 0 ? 0.05 + 2.2 * h1 : 0, C = h2 > 0 ? 0.05 + 2.2 * h2 : 0, B = 0.2 + 0.6 * Math.hypot(p[0] - q[0], p[2] - q[2]); return { k1, h1, k2, h2, D: A + B + C, A, B, C }; }
  // 활이 줄을 떠나기 전에는 누른 손을 놓지 않고, 누를 음은 활이 닿기 전에 미리 누른다
  plan(m) {
    if (m.k1 === m.k2) return { wait: 0, cross: null, sound: m.D / 2, mute: false }; if (m.h1 > 0 && m.h2 > 0) return { wait: 0, cross: Math.max(0, m.A + m.B / 2 - CROSS / 2), sound: m.D, mute: true };
    if (m.h1 > 0) return { wait: 0.17, cross: 0, sound: CROSS / 2, mute: false }; const c = Math.max(0, (m.h2 > 0 ? m.D : m.D / 2) - CROSS / 2); return { wait: 0, cross: c, sound: c + CROSS / 2, mute: false };
  }
  moving(m, t) { const o = (k, h, e) => ({ e: e || this.at(k, h), k, h }); if (m.k1 === m.k2) return o(m.k1, m.h1 + (m.h2 - m.h1) * smooth(t / m.D)); if (t < m.A) return o(m.k1, m.h1 * (1 - smooth(t / m.A))); if (t < m.A + m.B) return o(m.k1, 0, this.travel(m.k1, m.k2, (t - m.A) / m.B)); return o(m.k2, m.h2 * smooth((t - m.A - m.B) / Math.max(m.C, 1e-6))); }
  // 활이 th도 기울었을 때 닿는 줄(0부터)
  contact(th) { const m = Math.tan((th * Math.PI) / 180), { cy, cz } = this.R; let b = 0; for (let i = 1; i < 8; i++) if (cy[i] - m * cz[i] > cy[b] - m * cz[b]) b = i; return b; }
  arc(th) { const { tilt, arc } = this.R; if (th >= tilt[0]) return arc[0]; for (let i = 0; i < 7; i++) if (th >= tilt[i + 1]) return arc[i] + ((arc[i + 1] - arc[i]) * (th - tilt[i])) / (tilt[i + 1] - tilt[i]); return arc[7]; }
  // 활을 살짝 눌러 말총의 폭 전체가 줄에 닿게 한다. 두 줄에 함께 닿는 순간에는 누르는 힘이 0이다
  push(th) { const R = this.R, i = this.contact(th), e = th - R.tilt[i], g = e > 0 ? (i > 0 ? R.sw[i - 1] - R.tilt[i] : 1e9) : i < 7 ? R.tilt[i] - R.sw[i] : 1e9, p = clamp(1 - (e / g) ** 2, 0, 1); return { i, a: p * R.pr[i], b: p * R.sl[i] * Math.cos((th * Math.PI) / 180) }; }
  bow(th, S) { const R = this.R, { i, a: up } = this.push(th), d = S - R.arc[i], a = (th * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), [y0, y1, z0, z1] = R.hair, y = y0 + (y1 - y0) * clamp((z0 + d) / (z0 - z1), 0, 1) - R.sink + up; return { pos: [R.x, R.cy[i] - (c * y - n * d), R.cz[i] - (-n * y - c * d)], q: [-Math.sin(a / 2), 0, 0, Math.cos(a / 2)] }; }
  // 눌린 말총은 닿은 자리에서 꺾인 곧은 선이 된다. 미리 만들어 둔 일곱 자리 가운데 이웃한 둘을 섞는다
  hair(th, S, w) {
    const R = this.R, H = R.hd, n = H.length, { i: k, a, b } = this.push(th), d = clamp(S - R.arc[k], H[0], H[n - 1]), z0 = R.hair[2], L = z0 - R.hair[3], tri = (x, c) => { const s = z0 + x, q = z0 + c; return s < q ? s / q : (L - s) / (L - q); }; let i = 0; while (i < n - 2 && d > H[i + 1]) i++;
    const f = (d - H[i]) / (H[i + 1] - H[i]), v = (1 - f) * tri(d, H[i]) + f * tri(d, H[i + 1]); w.fill(0); w[i] = ((1 - f) / v) * a * 1000; w[i + 1] = (f / v) * a * 1000; w[n + i] = ((1 - f) / v) * b; w[n + i + 1] = (f / v) * b;
  }
  // 활을 쥔 손목이 꺾이는 각
  bend(th, S) { const { th: T, d: G, bend: B } = this.R, x = clamp(S - this.arc(th), G[0], G[G.length - 1]); let i = 0, j = 0; while (i < T.length - 2 && th > T[i + 1]) i++; while (j < G.length - 2 && x > G[j + 1]) j++; const u = clamp((th - T[i]) / (T[i + 1] - T[i]), 0, 1), v = (x - G[j]) / (G[j + 1] - G[j]); return [0, 1].map((n) => (B[i][j][n] * (1 - v) + B[i][j + 1][n] * v) * (1 - u) + (B[i + 1][j][n] * (1 - v) + B[i + 1][j + 1][n] * v) * u); }
}

// ---- 재질. three.js의 판이 달라 끼울 자리를 찾지 못하면 GLB의 보통 재질로 그린다
/** 살에 빛이 스며 그늘의 가장자리가 붉게 번지고, 눌린 손끝은 핏기가 빠진다. aPack: 그늘, 눌리는 자리, 그 둘레, 손톱(1) */
function softSkin(m, press) {
  const C = ShaderChunk, light = C.lights_physical_pars_fragment, lit = 'vec3 irradiance = dotNL * directLight.color;', out = 'reflectedLight.directDiffuse += irradiance *'; if (!light.includes(lit) || !light.includes(out) || !C.normal_fragment_begin.includes('mat3 tbn')) return m;
  m.onBeforeCompile = (s) => {
    s.uniforms.uPress = press; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aPack; varying vec4 vPack;').replace('#include <skinning_vertex>', '#include <skinning_vertex>\n vPack = aPack;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n uniform float uPress; varying vec4 vPack; vec3 gRed, gRest;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float nail = step( 0.5, vPack.a ); diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 1.15, 1.38, 1.29 ), vec3( 1.10, 1.44, 1.38 ), nail ), vPack.g * uPress ) * mix( vec3( 1.0 ), mix( vec3( 1.0, 0.87, 0.89 ), vec3( 1.0, 0.84, 0.86 ), nail ), vPack.b * uPress );`)
      // 살 속으로 번지는 빛은 붉을수록 멀리 간다: 붉은빛은 더 흐린 노멀로 밝기를 구하고, 번들거림만 또렷한 노멀을 쓴다
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        gRed = gRest = normal;
        #ifdef USE_NORMALMAP_TANGENTSPACE
        { vec2 px = vec2( textureSize( normalMap, 0 ) ), dx = dFdx( vNormalMapUv ) * px, dy = dFdy( vNormalMapUv ) * px; float lod = 0.5 * log2( max( max( dot( dx, dx ), dot( dy, dy ) ), 1e-6 ) ), up = log2( px.x / 4096.0 ); vec3 q;
          q = textureLod( normalMap, vNormalMapUv, max( lod, 2.7 + up ) ).xyz * 2.0 - 1.0; q.xy *= normalScale; gRed = normalize( tbn * q );
          q = textureLod( normalMap, vNormalMapUv, max( lod, 1.9 + up ) ).xyz * 2.0 - 1.0; q.xy *= normalScale; gRest = normalize( tbn * q );
          vec3 eye = normalize( vViewPosition ); normal = normalize( mix( normal, nonPerturbedNormal, 0.45 * ( 1.0 - smoothstep( 0.02, 0.30, dot( nonPerturbedNormal, eye ) ) ) ) ); normal = normalize( normal + eye * max( 0.0, 0.1 - dot( normal, eye ) ) ); }
        #endif`)
      .replace('#include <lights_physical_pars_fragment>', light.replace(lit, `${lit}
        float dR = dot( gRed, directLight.direction ), dG = dot( gRest, directLight.direction ); vec3 wrap = vec3( 0.36, 0.17, 0.11 ) * ( 1.0 - 0.7 * vPack.a ), soft = clamp( ( vec3( dR, dG, dG ) + wrap ) / ( 1.0 + wrap ), 0.0, 1.0 ); soft *= soft * ( 1.0 + 0.35 * wrap ) * directLight.color;`).replace(out, 'reflectedLight.directDiffuse += soft *'))
      .replace('#include <lights_fragment_begin>', C.lights_fragment_begin.replace(/\? (getShadow\( directionalShadowMap[^;]*\)) : 1\.0;/, '? pow( vec3( $1 ), vec3( 0.55, 0.95, 1.15 ) ) : vec3( 1.0 );'))
      .replace('#include <lights_fragment_maps>', C.lights_fragment_maps.replace(/(\w+) \+= getIBLIrradiance\( geometryNormal \);/, '$1 += vec3( getIBLIrradiance( gRed ).r, getIBLIrradiance( gRest ).gb );'))
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float occ = clamp( vPack.r * 1.18, 0.0, 1.0 ), gloss = clamp( occ * occ * 1.1, 0.0, 1.0 ); vec3 shade = pow( vec3( occ ), vec3( 0.72, 1.0, 1.16 ) ); reflectedLight.indirectDiffuse *= shade; reflectedLight.directDiffuse *= mix( vec3( 1.0 ), shade, 0.35 ); reflectedLight.indirectSpecular *= gloss; reflectedLight.directSpecular *= mix( 1.0, gloss, 0.5 );
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= gloss; clearcoatSpecularDirect *= mix( 1.0, gloss, 0.5 );
        #endif`);
  };
  m.customProgramCacheKey = () => 'ajaeng-skin-1'; return m;
}
/** 줄은 지름이 0.6~1.1mm라 멀리서 보면 끊겨 보인다. 화면에서 1.4픽셀보다 가늘어질 때만 그만큼 굵게 그린다 */
function thinLine(o, radius) {
  const m = o.material.clone(), px = { value: 0 }, size = new Vector2();
  o.onBeforeRender = (r, _, camera) => { const t = r.getRenderTarget?.(); px.value = 2 / (camera.projectionMatrix.elements[5] * (t ? t.height : r.getDrawingBufferSize(size).y)); };
  m.onBeforeCompile = (s) => { s.uniforms.uPx = px; s.uniforms.uR = { value: radius }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n uniform float uPx, uR;').replace('#include <project_vertex>', '#include <project_vertex>\n mvPosition.xyz += normalize( transformedNormal ) * max( 0.0, 0.7 * uPx * -mvPosition.z - uR ); gl_Position = projectionMatrix * mvPosition;'); };
  m.customProgramCacheKey = () => 'ajaeng-string-1'; return m;
}
