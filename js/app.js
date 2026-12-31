// 아쟁 계이름 앱. 음 고르기: 숫자 단추나 단축키로 음을 고르면 두 손의 3D, 줄 지도, 깊이 자, 소리가 바뀐다
// 음계 따라 하기: 한 음씩 켜 보이면 줄과 깊이로 된 판에서 같은 음을 누른다. 차례와 안내 글은 follow.js에 있다
// 모델(AJ_Player_App.glb)과 모듈(aj_player.js)은 앱용 묶음 그대로다. 3D를 열 수 없는 기기에서는 음별 그림(img/n)과 소리로 보여 준다
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { loadAjaeng } from "./aj_player.js";
import { Voice } from "./voice.js";
import { Follow, SCALES, cmDepth } from "./follow.js";
import { createSong } from "./song.js";

const $ = (i) => document.getElementById(i), all = (q) => document.querySelectorAll(q), D = JSON.parse($("data").textContent), N = D.notes, still = matchMedia("(prefers-reduced-motion: reduce)").matches, clamp = THREE.MathUtils.clamp;
const SOL = ["도", "레", "미", "파", "솔", "라", "시"], RANGE = { 2: "가장 낮은", 3: "더 낮은", 4: "낮은", 5: "높은" }, find = (oct, digit, sharp) => N.find((n) => n.oct === oct && n.digit === digit && n.sharp === sharp);
const state = { tab: "free", oct: 4, sharp: false, note: find(4, 3, false), kind: "", view: "왼손", sound: true, seen: "", ready: false, mm: -1, quiet: false, rate: 1 };

// ---- 3D
let renderer; try { renderer = new THREE.WebGLRenderer({ canvas: $("gl"), antialias: true, alpha: true }); } catch (e) { $("stage").classList.add("no3d"); $("wait").remove(); $("views").textContent = "3D를 열 수 없어 그림으로 보여 줍니다"; }
const box = $("stage"), canvas = $("gl"), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1.2, 0.03, 12), ctl = new OrbitControls(cam, canvas), voice = new Voice(), UP = new THREE.Vector3(0, 1, 0), tmpE = new THREE.Vector3(), sun = new THREE.DirectionalLight(0xfff4ea, 2.35), rim = new THREE.DirectionalLight(0xe9f1ff, 0.7);
let player = null, fly = null, dirty = true, last = 0, userMoved = false, wasHidden = false, gaugeNote = null;
ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.minDistance = 0.1; ctl.maxDistance = 4.5; ctl.maxPolarAngle = 1.75; ctl.enableZoom = false; ctl.enablePan = false;
canvas.addEventListener("pointerdown", () => { ctl.enableZoom = true; fly = null; userMoved = true; }); canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") ctl.enableZoom = false; });
function fallback2d(msg) {
  if (player) { player.stop(); player = null; }
  renderer = null; state.ready = false; state.kind = "";
  $("stage").classList.add("no3d"); $("wait")?.remove(); $("views").textContent = msg; poster(state.note);
  if (state.tab === "song") song.stop();
  if (state.tab === "lesson" && F.running) { if (F.way === "play" && F.phase !== "pause") F.pause(); else if (F.phase === "show") F.again(); }
  paint();
}
if (renderer) {
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true;
  const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), panel = (w, h, color, power, at) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(...at); m.lookAt(0, 0, 0); s.add(m); };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfe6ec).multiplyScalar(0.36), side: THREE.BackSide }))); panel(7, 7, 0xfffaf5, 5, [6, 6, -6]); panel(3, 8, 0xf1efec, 2, [-8, 3, -1]); panel(8, 3, 0xffffff, 1.6, [0, 9, 3]); panel(16, 16, 0x8d8a88, 0.5, [0, -9, 0]);
  scene.environment = pm.fromScene(s, 0.02).texture; scene.environmentIntensity = 0.78; pm.dispose();
  s.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  sun.castShadow = true; sun.shadow.mapSize.setScalar(matchMedia("(pointer: coarse)").matches ? 1024 : 2048); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.0012; sun.shadow.radius = 4; rim.position.set(-0.8, 1.2, 1.6); scene.add(sun, sun.target, rim);
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); fallback2d("3D 화면이 중단되어 그림으로 보여 줍니다"); });
}
// 이 페이지에는 GLB를 그대로 올릴 수 없어, 압축한 글자 파일로 싸 두었다가 원래 파일로 되돌려 연다
async function load() {
  const r = await fetch("data/player.txt"); if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (typeof DecompressionStream !== "function") throw new Error("DecompressionStream unavailable");
  let b64;
  if (r.body) {
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; $("bar").style.width = Math.min(1, got / D.bytes) * 100 + "%"; $("pct").textContent = `손과 악기를 불러오는 중 ${(got / 1e6).toFixed(1)} / ${(D.bytes / 1e6).toFixed(1)}MB`; }
    b64 = await new Blob(parts).text();
  } else b64 = await r.text();
  let bin;
  if (typeof Uint8Array.fromBase64 === "function") bin = Uint8Array.fromBase64(b64);
  else { const raw = atob(b64); bin = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i); }
  return loadAjaeng(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
function look(now = still) {
  if (!player) return; const g = player.view(state.view, cam, state.tab === "song" ? song.names : null); userMoved = false; dirty = true;
  if (now) { ctl.target.copy(g.target); cam.position.copy(g.position); fly = null; } else fly = { a: ctl.target.clone(), e: cam.position.clone(), g, t: 0 };
}
function draw(dt, must) {
  if (!renderer) return;
  if (fly) { fly.t = Math.min(1, fly.t + dt / 0.7); const u = 1 - (1 - fly.t) ** 3; ctl.target.lerpVectors(fly.a, fly.g.target, u); cam.position.lerpVectors(fly.e, fly.g.position, u); if (fly.t >= 1) fly = null; must = true; }
  if (!ctl.update() && !must) return; const R = cam.position.distanceTo(ctl.target), e = tmpE.copy(cam.position).sub(ctl.target).setY(0).normalize().applyAxisAngle(UP, 0.72), r = clamp(R * 0.42, 0.16, 1.1), c = sun.shadow.camera; sun.target.position.copy(ctl.target); sun.position.copy(ctl.target).addScaledVector(e, 1.15).addScaledVector(UP, 1.55);
  if (Math.abs(c.right - r) > r * 0.12) { c.left = c.bottom = -r; c.right = c.top = r; c.near = 0.2; c.far = 4; c.updateProjectionMatrix(); }
  px.value = (1.2 * renderer.getPixelRatio() * 2) / (cam.projectionMatrix.elements[5] * renderer.getDrawingBufferSize(buf).y); renderer.render(scene, cam);
}
function size() { if (!renderer) return; const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; }
function frame(t) {
  requestAnimationFrame(frame); if (document.hidden || !player || !renderer) { wasHidden = true; last = t; return; }
  const dt = wasHidden ? 0 : Math.min(1, (t - last) / 1000); wasHidden = false; last = t; const moved = player.tick(dt * state.rate); sing(); if (state.tab === "song") song.tick();
  if (state.tab === "free") { const mm = player.state.k === state.note.string ? player.state.h * 1000 : 0; if (Math.abs(mm - state.mm) > 0.05) { state.mm = mm; $("knob")?.setAttribute("cy", GY(mm).toFixed(1)); $("fill")?.setAttribute("y2", GY(mm).toFixed(1)); } }      // 깊이 자는 지금 누르는 깊이를 따라간다
  if (moved || dirty) paintPress(); if (player.name !== state.seen) { state.seen = player.name; if (state.view === "왼손" && state.tab !== "song") look(); }                                                // 왼손 화면은 손이 옮겨 간 줄을 따라간다
  const must = moved || dirty; dirty = false; draw(Math.min(dt, 0.1), must);
}
/** 지금 켜는 음을 소리에 알린다: 높이, 활의 세기와 방향, 줄. 활이 다른 줄 위를 지나가는 동안에는 소리를 내지 않는다 */
function sing() { if (tone) voice.set(tone.midi, tone.gain, tone.dir ?? 1, tone.key); else { const s = player.state, on = state.tab === "song" ? player.sounding : player.contact === state.note.string; voice.set(player.midi, state.quiet || !on ? 0 : player.gain, s.v < 0 ? -1 : 1, player.contact); } }
// 켜는 줄을 파랗고 굵게 덧그린다. 줄과 같은 뼈대와 떨림을 쓰고, 화면에서 늘 같은 굵기로 보이게 한다
const px = { value: 0 }, buf = new THREE.Vector2(); let glow = [];
function glows(p) {
  const m = new THREE.MeshBasicMaterial({ color: 0x1c8dff, toneMapped: false }); m.onBeforeCompile = (sh) => { sh.uniforms.uPx = px; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n uniform float uPx;").replace("#include <project_vertex>", "#include <project_vertex>\n mvPosition.xyz += normalize( transformedNormal ) * uPx * -mvPosition.z; gl_Position = projectionMatrix * mvPosition;"); }; m.customProgramCacheKey = () => "ajaeng-glow-1";
  return p.strings.map((s) => {
    const g = new THREE.SkinnedMesh(s.geometry, m); g.bind(s.skeleton, s.bindMatrix); g.morphTargetInfluences = s.morphTargetInfluences; g.frustumCulled = false; g.visible = false; g.position.copy(s.position); g.quaternion.copy(s.quaternion); g.scale.copy(s.scale); s.parent.add(g); return g;
  });
}
const light = (k) => glow.forEach((g, i) => (g.visible = i === k - 1));

// ---- 음 고르기
const ORN = { 농현: (n) => (n.semis ? "켜는 동안 줄을 얕게, 깊게 번갈아 눌러 음을 떱니다." : "켜는 동안 줄을 눌렀다 놓으며 본음과 그 위 사이를 떱니다."), 추성: () => "음의 끝에서 줄을 더 눌러 한 음 위로 밀어 올립니다.", 퇴성: (n) => (n.semis >= 2 ? "음의 끝에서 줄을 놓아 한 음 아래로 흘려 내립니다." : "한 음 위까지 누른 채 시작해 본음으로 내려옵니다.") };
function tell(n) { const w = `${n.string}번 줄${n.semis ? ` ${cmDepth(n.depth)}` : ""}`; return state.kind ? `${w}. ${ORN[state.kind](n)}` : n.semis ? `검지와 중지를 모아 ${n.string}번 줄을 ${cmDepth(n.depth)} 누릅니다. 열린 음 ${D.strings[n.string - 1].open}보다 반음 ${n.semis}개 높습니다.` : `${n.string}번 줄을 누르지 않고 켭니다. 왼손은 줄 위에 얹어 둡니다.`; }
// 3D가 준비되기 전이나 3D를 열 수 없을 때는 그 음의 그림을 보여 준다
function poster(n) { if (state.ready) return; const im = $("still"); im.src = `img/n/${n.id.replace("#", "s")}.webp`; im.alt = `${n.name}: 줄을 누르는 왼손의 그림`; im.hidden = false; }
let tid = 0, job = 0, tone = null;
/** 음 하나에 활 한 번. sec: 소리의 길이(초), quiet: 소리 없이 움직임만, soon: 손이 이미 그 음에 있으면 바로 켠다, done: 끝났을 때(도중에 다른 음을 켜면 부르지 않는다) */
function play(n, { kind = "", sec = kind ? 3.6 : 2.4, quiet = false, soon = false, bow, done } = {}) {
  const me = ++job, end = () => { if (me === job) done?.(); }; clearTimeout(tid); state.note = n; state.quiet = quiet; tone = null; if (state.sound) { if (!voice.on) voice.toggle(); else voice.wake(); } poster(n); light(n.string); dirty = true;
  if (player && !still) { player.sequence([{ note: n.name, ornament: kind, beats: sec, bow }], { beat: 1, soon, onEnd: end }); return; }
  if (player) player.note(n.name, { now: true, bow: false });                      // 움직임을 줄인 기기에서는 자세만 바꾸고 소리를 낸다
  tone = { midi: n.midi, gain: quiet ? 0 : 0.9, key: n.string, dir: bow ?? 1 }; voice.set(n.midi, tone.gain, tone.dir, n.string); tid = setTimeout(() => { if (tone) tone.gain = 0; voice.set(n.midi, 0, 1, n.string); tid = setTimeout(end, 250); }, sec * 1000);
}
function hush() { job++; clearTimeout(tid); tone = null; player?.stop(); voice.set(state.note.midi, 0, 1, state.note.string); }
/** 음역(2~5), 숫자(1~7), 반음인지. key는 받은 단축키의 이름 */
function press(oct, digit, sharp, key) {
  const n = find(oct, digit, sharp), name = `${RANGE[oct]} ${SOL[digit - 1]}${sharp ? "♯" : ""}`; if (!key || (n && n.state !== "out")) { state.oct = oct; state.sharp = sharp; } let msg;
  if (!n) msg = sharp && digit === 3 ? "미♯은 파와 같은 음입니다. 반음을 끄고 4번을 누르세요." : sharp && digit === 7 ? "시♯은 도와 같은 음입니다. 한 음역 위의 1번을 누르세요." : "아쟁의 가장 낮은 음은 솔2입니다. 이 음역에서는 5, 6, 7번을 누르세요.";
  else if (n.state === "out") msg = `${n.name}: 이 아쟁으로는 낼 수 없는 음입니다. 8번 줄을 ${cmDepth(n.need)} 눌러야 하는데, ${cmDepth(N.find((x) => x.id === "G5").depth)}인 솔5에서 이미 손이 앞판에 거의 닿습니다.`;
  else { const lost = state.kind && player && !player.can(n.name, state.kind) ? state.kind : ""; if (lost) state.kind = ""; play(n, { kind: state.kind }); msg = lost ? `이 음에서는 줄을 더 누를 여유가 없어 ${lost}을 할 수 없습니다. 그대로 켭니다.` : tell(n); }
  $("say").textContent = msg; if (key) got(key, n, name); paint();
}
function got(key, n, name) { $("got").classList.add("key"); $("got").textContent = `받은 키: ${key} → ${n && n.state !== "out" ? n.name : name + " (없는 음)"}`; }
function shift(d) { state.oct = clamp(state.oct + d, 2, 5); paint(); }

// ---- 줄 지도와 깊이 자
const svg = (tag, a, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };
const MX = (mm) => 190 - (mm / D.tail) * 178, MY = (k) => 13 + (k - 1) * 15.5, GY = (mm) => 12 + mm * 2.1;
function buildMap() {
  const m = $("map"); m.append(svg("rect", { x: MX(D.bow) - 2.5, y: 4, width: 5, height: 127, rx: 2.5, class: "bow" }));
  for (const s of D.strings) { const y = MY(s.k), x = MX(s.bridge); m.append(svg("line", { x1: MX(D.tail), x2: MX(0), y1: y, y2: y, class: "s", "data-k": s.k, "stroke-width": (1 + s.r * 1.6).toFixed(2) }), svg("path", { d: `M${(x - 3.2).toFixed(1)} ${y + 4.5}L${x.toFixed(1)} ${y - 4}L${(x + 3.2).toFixed(1)} ${y + 4.5}Z`, class: "peg", "data-k": s.k }), svg("text", { x: 196, y: y + 3.6, class: "t", "data-k": s.k }, `${s.k} ${s.open}`)); }
  m.append(svg("circle", { id: "dot", r: 5.2, class: "dot" }));
}
function paintMap(n) { for (const e of all("#map [data-k]")) e.classList.toggle("on", +e.dataset.k === n.string); const d = $("dot"); d.setAttribute("cx", MX(D.strings[n.string - 1].press).toFixed(1)); d.setAttribute("cy", MY(n.string)); d.classList.toggle("rest", !n.semis); }
function paintGauge(n) {
  const g = $("gauge"), on = N.filter((x) => x.string === n.string && x.state !== "out"); g.replaceChildren(svg("line", { x1: 66, x2: 66, y1: GY(0), y2: GY(55), class: "track" }), svg("line", { id: "fill", x1: 66, x2: 66, y1: GY(0), y2: GY(n.depth), class: "fill" }));
  const low = { true: -99, false: -99 };                                           // 이름이 겹치지 않게, 가까운 음은 아래로 조금 밀어 적는다
  for (const x of on) { const y = GY(x.depth), me = x === n, ty = (low[x.sharp] = Math.max(y, low[x.sharp] + 11.5)); g.append(svg("line", { x1: x.sharp ? 66 : 59, x2: x.sharp ? 73 : 66, y1: y, y2: y, class: "tick" }), svg("text", { x: x.sharp ? 77 : 55, y: ty + 3.8, "text-anchor": x.sharp ? "start" : "end", class: me ? "on" : "" }, x.name)); }
  g.append(svg("circle", { id: "knob", cx: 66, cy: GY(n.depth), r: 4.6, class: "knob" })); state.mm = -1; $("g-cap").textContent = `${n.string}번 줄의 깊이`;
}
function facts(n) { $("f-str").textContent = `${n.string}번`; $("f-dep").textContent = n.semis ? cmDepth(n.depth) : "얹기"; $("f-bow-t").textContent = "활의 몸 쪽"; $("f-bow").textContent = `${Math.abs(Math.round(n.tilt))}° ${n.tilt > 0 ? "올림" : "내림"}`; }
function paint() {
  const app = $("app"), free = state.tab === "free", tune = state.tab === "song"; app.dataset.tab = state.tab; app.dataset.phase = free || tune ? "" : F.phase; app.dataset.way = F.way; for (const b of all("#tabs button")) b.setAttribute("aria-pressed", b.dataset.tab === state.tab);
  for (const b of all("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === state.view); $("sound").setAttribute("aria-pressed", state.sound); $("sound").textContent = state.sound ? "소리 켬" : "소리 끔"; awake(tune ? song.playing : !free && F.way === "play" && F.running && F.phase !== "pause"); if (!free && !tune) return paintLesson();
  const n = state.note; $("n-name").textContent = n.name; $("n-sub").textContent = `${RANGE[n.oct]} ${n.sol}${n.state === "new" ? " · 시험" : ""}`;
  facts(n); if (tune) return song.paint();
  for (const b of all("#ranges button")) b.setAttribute("aria-checked", +b.dataset.oct === state.oct); $("sharp").setAttribute("aria-pressed", state.sharp);
  for (const b of all("#digits button")) { const d = +b.dataset.d, x = find(state.oct, d, state.sharp), name = SOL[d - 1] + (state.sharp ? "♯" : ""), kind = !x ? "none" : x.state; b.children[1].textContent = name; b.children[2].textContent = { none: "없음", out: "없음", new: "시험", have: "" }[kind]; b.dataset.kind = kind; b.setAttribute("aria-pressed", x === n); b.setAttribute("aria-label", `${d}번, ${RANGE[state.oct]} ${name}${kind === "none" || kind === "out" ? ", 낼 수 없는 음" : kind === "new" ? ", 시험 음" : ""}`); }
  for (const b of all("#kinds button")) { b.setAttribute("aria-checked", b.dataset.kind === state.kind); b.setAttribute("aria-disabled", String(!!(b.dataset.kind && (!player || !player.can(n.name, b.dataset.kind))))); }
  for (const r of all("tr[data-id]")) r.classList.toggle("on", r.dataset.id === n.id); paintMap(n); if (gaugeNote !== n) { gaugeNote = n; paintGauge(n); }
}

// ---- 음계 따라 하기. 판의 세로줄은 아쟁의 줄(왼쪽이 1번), 아래로 갈수록 깊이 누른 음이다
const F = new Follow(N, { play: (n, o) => { play(n, o); countdown(o.quiet ? o.sec : 0); }, stop: () => { hush(); countdown(0); }, change: () => paint() }), NOW = { ask: "누를 차례", show: "듣는 중", right: "맞았습니다", turn: "켤 차례", pause: "멈춤" };
/** 곡 연습. 차례와 화면은 song.js에 있고, 소리와 3D는 아래 부품으로 움직인다 */
const song = createSong({
  $, notes: N, voice, still, player: () => player, hush, play, look: () => look(), paint: () => paint(),
  begin() { hush(); state.quiet = false; if (state.sound) { if (!voice.on) voice.toggle(); else voice.wake(); } },
  show(n) { state.note = n; light(n.string); poster(n); dirty = true; },
  tone(t) { tone = t; voice.set(t?.midi ?? state.note.midi, t?.gain ?? 0, t?.dir ?? 1, t?.key ?? state.note.string); },
});
let made = null, cols = [];
/** 올린 반음 수 → 판의 세로 자리(0~1). 이웃한 음의 칸이 40px보다 좁아지지 않게, 누르지 않은 자리와 첫 음 사이를 조금 줄였다 */
const ROW = [0, 0.2, 0.4, 0.7, 1], place = (h, one) => { if (one) return h / 7; h = clamp(h, 0, 4); const i = Math.min(3, Math.floor(h)); return ROW[i] + (ROW[i + 1] - ROW[i]) * (h - i); };
function buildBoard(s) {
  made = s; const notes = s.ids.map((i) => N.find((n) => n.id === i)), b = $("board"), one = s.strings.length === 1; b.className = one ? "one" : notes.every((n) => !n.semis) ? "bare" : ""; b.style.setProperty("--n", s.strings.length); b.setAttribute("aria-label", `${s.name}: 줄과 깊이`);
  b.innerHTML = s.strings.map((k) => `<div class="col" data-k="${k}"><span>${k}번${s.strings.length > 5 ? "" : " 줄"}</span><div><u style="width:${(1 + D.strings[k - 1].r * 3).toFixed(1)}px"></u><i></i>${notes.filter((n) => n.string === k).map((n, i) => `<button data-note="${n.id}" class="${one ? (i % 2 ? "r" : "l") : ""}" style="--s:${place(n.semis, one).toFixed(4)}"><b>${n.name}</b>${n.semis ? ` <small>${cmDepth(n.depth)}</small>` : s.strings.length > 5 ? "" : " <small>얹기</small>"}<em></em></button>`).join("")}</div></div>`).join(""); cols = [...b.querySelectorAll(".col")].map((c) => ({ k: +c.dataset.k, i: c.querySelector("i"), one, h: null }));
}
/** 음계 단추의 작은 그림: 가로가 줄 여덟, 세로가 깊이 */
function mini(s) { const P = s.ids.map((i) => N.find((n) => n.id === i)), y = (n) => 4 + n.semis * 3.1; return `<svg viewBox="0 0 52 30" aria-hidden="true">${D.strings.map((_, i) => `<path d="M${5 + i * 6} 2V28"/>`).join("")}${P.map((n) => `<circle cx="${5 + (n.string - 1) * 6}" cy="${y(n).toFixed(1)}" r="2.5"/>`).join("")}</svg>`; }
/** 지금 누르는 깊이만큼 그 줄을 파랗게 채운다. 화면마다 부른다 */
function fill(c, h) { if (h === c.h || (h !== null && c.h !== null && Math.abs(h - c.h) < 0.002)) return; c.h = h; c.i.style.height = h === null ? 0 : `calc((100% - var(--c)) * ${clamp(h, 0, 1).toFixed(3)} + var(--c) / 2)`; }
function paintPress() { if (state.tab !== "lesson" || !F.running) return; const s = player.state, now = player.motion.semis(s.k, s.h); for (const c of cols) fill(c, c.k === s.k ? place(now, c.one) : null); }
function paintLesson() {
  const p = F.phase, n = F.note, r = F.result; $("say").textContent = F.say; for (const b of all("#ways button")) b.setAttribute("aria-checked", b.dataset.way === F.way); for (const b of all("#scales button")) b.classList.toggle("fin", F.finished.has(b.dataset.scale));
  if (p === "pick") { $("n-name").textContent = "음계를 고르세요"; $("n-sub").textContent = ""; $("got").textContent = ""; return; } if (made !== F.scale) buildBoard(F.scale);
  if (p === "end") { $("n-name").textContent = F.way === "play" ? `${r.all}음` : `${r.ok}/${r.all}`; $("n-sub").textContent = F.way === "play" ? "끝까지 켰습니다" : "한 번에 누른 음"; $("n-miss").textContent = F.way === "play" || r.miss.length ? "" : "모두 맞았습니다"; }
  else { $("n-name").textContent = n.name; $("n-sub").textContent = NOW[p]; facts(n); }
  if (!player || p === "end") for (const c of cols) fill(c, p !== "end" && c.k === n.string ? place(n.semis, c.one) : null);
  for (const b of all("#board button")) {
    const x = N.find((y) => y.id === b.dataset.note), i = F.list.indexOf(x), off = F.running && i < 0, done = i >= 0 && (i < F.i || p === "end" || (p === "right" && i === F.i)), cur = i === F.i && F.running, c = b.classList; c.toggle("off", i < 0); c.toggle("done", done); c.toggle("miss", done && !!F.marks[i]); c.toggle("now", cur && ["show", "turn", "right"].includes(p)); c.toggle("hint", cur && F.hint); c.toggle("bad", F.bad === x); b.disabled = off; b.tabIndex = F.way === "touch" && !off ? 0 : -1;
    b.lastElementChild.textContent = !done || F.way === "play" ? "" : F.marks[i] ? "△" : "○"; b.setAttribute("aria-label", `${x.name}, ${x.string}번 줄${x.semis ? ` ${cmDepth(x.depth)}` : ", 누르지 않은 음"}${done ? (F.marks[i] ? ", 다시 볼 음" : ", 마친 음") : ""}`);
  }
  $("p-name").textContent = `${F.scale.name}${F.part ? " · 틀린 음" : F.up ? " · 올라가기" : " · 내려오기"}`; $("p-num").textContent = `${Math.min(F.i + 1, r.all)} / ${r.all}`; $("again").textContent = F.way === "touch" ? "다시 듣기" : p === "pause" ? "이어서 하기" : "잠깐 멈춤";
  $("a-turn").textContent = F.part ? "처음부터" : F.up ? "내려오기" : "올라가기"; $("a-turn").dataset.after = F.part ? "full" : "turn"; $("a-miss").hidden = !r.miss.length; $("a-miss").classList.toggle("go", !!r.miss.length); $("a-turn").classList.toggle("go", !r.miss.length); if (!$("got").classList.contains("key")) $("got").textContent = F.way === "touch" ? "숫자 키로도 누릅니다. 0은 다시 듣기, Esc는 그만하기입니다." : "0은 잠깐 멈춤, Esc는 그만하기입니다.";
}
/** 악기로 켤 시간이 줄어드는 막대 */
function countdown(sec) { $("left").getAnimations().forEach((a) => a.cancel()); if (sec && !still) $("left").animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: sec * 1000, easing: "linear" }); }
/** 악기로 켜는 동안에는 화면을 누르지 않으므로 휴대폰 화면이 꺼지지 않게 부탁한다(되는 브라우저에서만) */
let lock = null, wish = false, lockSeq = 0;
function awake(on) { if (on === wish) return; wish = on; const seq = ++lockSeq; if (on) navigator.wakeLock?.request("screen").then((l) => { if (wish && seq === lockSeq) lock = l; else l.release().catch(() => {}); }).catch(() => {}); else { lock?.release().catch(() => {}); lock = null; } }
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    wasHidden = true;
    if (state.tab === "song") { song.stop(); state.quiet = true; }
    else if (state.tab === "free") { hush(); state.quiet = true; }                       // 돌아왔을 때 멈추던 활의 끝소리가 새어 나오지 않게 한다
    else if (F.way === "play" && F.running && F.phase !== "pause") { F.pause(); state.quiet = true; }
    voice.mute(true);
  } else {
    if (state.sound && voice.on && (tone?.gain || (player?.busy && !state.quiet))) voice.wake();
    if (wish) { wish = false; awake(true); }
  }
});
/** 단축키나 표에서 온 음을 따라 하기의 답으로 받는다 */
function answer(oct, digit, sharp, key) { const n = find(oct, digit, sharp), name = `${RANGE[oct]} ${SOL[digit - 1]}${sharp ? "♯" : ""}`; if (key) got(key, n, name); F.press(n, n?.name ?? name); }
function tab(t) { if (state.tab === t) return; const from = state.tab; hush(); if (from === "song") song.close(); state.tab = t; $("got").classList.remove("key"); if (t === "free") { F.quit(); const n = state.note; state.oct = n.oct; state.sharp = n.sharp; $("got").textContent = HELLO[1]; $("say").textContent = HELLO[0]; } else F.quit(); if (t === "song") song.open(); else if (from === "song") look(); paint(); }
const HELLO = ["숫자 단추를 누르면 그 음을 한 활 켭니다.", "점선은 선생님 확인 전의 시험 음입니다."];

// ---- 단추와 단축키. 키는 글자가 아니라 자판의 자리(code)로 읽는다: Shift + 2가 @로 바뀌어도 2번으로 받는다
document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.tab) tab(d.tab); else if (b.closest("#song")) song.click(b);
  // 음 고르기
  else if (d.d) press(state.oct, +d.d, state.sharp); else if (d.oct) { state.oct = +d.oct; paint(); } else if (b.id === "sharp") { state.sharp = !state.sharp; if (state.sharp) $("say").textContent = "반음은 선생님 확인 전의 시험 음이라 점선으로 표시합니다. 숫자를 누르세요."; paint(); }
  else if ("kind" in d) { if (!player) { if (d.kind) $("say").textContent = "3D를 불러온 뒤에 시김새를 고를 수 있습니다."; return; } if (b.getAttribute("aria-disabled") === "true") { $("say").textContent = `이 음에서는 줄을 더 누를 여유가 없어 ${d.kind}을 할 수 없습니다.`; return; } state.kind = d.kind; press(state.note.oct, state.note.digit, state.note.sharp); }
  // 따라 하기
  else if (d.way) F.choose(d.way); else if (d.scale) { F.start(d.scale); $("again").focus({ preventScroll: true }); } else if (d.note) { const n = N.find((x) => x.id === d.note); if (F.running) F.press(n); else play(n); } else if (b.id === "again") F.way === "touch" ? F.again() : F.pause(); else if (b.id === "quit" || b.id === "a-list") leave(); else if (d.after) { F.after(d.after); $("again").focus({ preventScroll: true }); }
  // 함께 쓰는 단추
  else if (d.view) { state.view = d.view; look(); paint(); } else if (b.id === "sound") { state.sound = !state.sound; if (voice.on !== state.sound) voice.toggle(); paint(); }
  else if (d.lesson) { tab("lesson"); F.start(d.lesson); $("app").scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" }); }
  else if (d.go) { const n = N.find((x) => x.id === d.go); tab("free"); press(n.oct, n.digit, n.sharp); $("app").scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" }); }
});
function leave() { const s = F.scale; F.quit(); $("scales").querySelector(`[data-scale=${s.id}]`)?.focus({ preventScroll: true }); }
addEventListener("keydown", (e) => {
  if (e.key === "Alt") { e.preventDefault(); return; } if (e.metaKey || e.target.closest?.("input,textarea,select")) return;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) {
    const rb = e.target.closest?.('[role="radiogroup"] button');
    if (rb) {
      const group = [...rb.closest('[role="radiogroup"]').querySelectorAll("button")].filter((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true"), idx = group.indexOf(rb);
      if (idx >= 0 && group.length > 1) { e.preventDefault(); const step = e.code === "ArrowLeft" || e.code === "ArrowUp" ? -1 : 1, next = group[(idx + step + group.length) % group.length]; next.focus(); next.click(); return; }
    }
  }
  if (state.tab === "song") { song.key(e); return; }
  const m = /^(?:Digit|Numpad)([0-7])$/.exec(e.code), mods = [e.ctrlKey && "Ctrl", e.shiftKey && "Shift", e.altKey && "Alt"].filter(Boolean), run = state.tab === "lesson" && F.running;
  if (m && m[1] === "0") { if (run && !mods.length) { e.preventDefault(); if (!e.repeat) $("again").click(); } }
  else if (m) {
    if (state.tab === "lesson" && (F.phase === "pick" || (run && F.way === "play"))) return;
    e.preventDefault(); if (e.repeat) return;
    const oct = e.ctrlKey ? 4 : e.shiftKey ? 5 : run ? F.want.oct : state.oct, key = [...mods, m[1]].join(" + ");
    if (run) answer(oct, +m[1], e.altKey, key);
    else if (state.tab === "lesson") { const n = find(oct, +m[1], e.altKey), name = `${RANGE[oct]} ${SOL[+m[1] - 1]}${e.altKey ? "♯" : ""}`; got(key, n, name); if (n && n.state !== "out") play(n); }
    else press(oct, +m[1], e.altKey ? true : mods.length ? false : state.sharp, key);
  }
  else if (e.code === "Escape" && state.tab === "lesson" && F.phase !== "pick") leave();
  else if (state.tab === "free" && !e.ctrlKey && !e.altKey && ["Minus", "NumpadSubtract"].includes(e.code)) shift(-1); else if (state.tab === "free" && !e.ctrlKey && !e.altKey && ["Equal", "NumpadAdd"].includes(e.code)) shift(1);
});
addEventListener("keyup", (e) => { if (e.key === "Alt") e.preventDefault(); });      // 윈도에서 Alt만 눌렀다 떼면 브라우저 메뉴로 넘어가는 것을 막는다

$("scales").innerHTML = SCALES.map((s) => `<button data-scale="${s.id}">${mini(s)}<b>${s.name}</b><small>${s.about}<span> · ${s.ids.length}음</span></small></button>`).join("");
buildMap(); paint(); poster(state.note); $("say").textContent = HELLO[0]; size(); new ResizeObserver(() => { size(); if (player && !userMoved) look(true); }).observe(box);
if (renderer) load().then((p) => { player = p; const miss = N.filter((n) => n.state !== "out" && !p.notes.has(n.name)); if (miss.length) console.error("모델에 없는 음", miss.map((n) => n.name)); scene.add(p.object); glow = glows(p); if (state.note.name !== p.name) p.note(state.note.name, { now: true, bow: false }); state.seen = p.name; light(state.note.string); look(true); state.ready = true; $("still").hidden = true; $("wait").remove(); paint(); if (location.hostname === "127.0.0.1" || location.hostname === "localhost") window.__a = { THREE, player, state, F, song, voice, press, N, cam, ctl, renderer, scene, look, draw, light }; requestAnimationFrame((t) => { last = t; frame(t); }); }).catch((e) => { console.error(e); fallback2d("3D를 불러오지 못해 그림으로 보여 줍니다"); });
