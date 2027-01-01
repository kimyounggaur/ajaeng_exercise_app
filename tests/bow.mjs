// 앱의 3D 모듈(js/aj_player.js)을 화면 없이 돌려, 다섯 곡에서 소리가 끊기지 않고 활이 적힌 방향대로 가는지 본다.
// 실행: node tests/bow.mjs (저장소의 맨 위 폴더에서, Node 22.15 이상). 설치할 것은 없다. 그림과 소리는 보거나 듣지 않는다
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { SONGS, SONG_SETUP } from '../js/songs.js';
import { ONE_SEC, SPEEDS, bowAt, hardSpots, playPlan, readSong, secondsPerBeat, toSequence } from '../js/score.js';

const root = new URL('../', import.meta.url), text = (path) => readFileSync(new URL(path, root), 'utf8');
registerHooks({ resolve(name, context, next) {                                       // index.html의 importmap과 같은 일: three를 vendor에서 찾는다
  if (name === 'three') return { url: new URL('vendor/three.module.min.js', root).href, format: 'module', shortCircuit: true };
  if (name.startsWith('three/addons/')) return { url: new URL('vendor/addons/' + name.slice(13), root).href, format: 'module', shortCircuit: true };
  return next(name, context);
} });
globalThis.self ??= globalThis;
const { loadAjaeng } = await import(new URL('js/aj_player.js', root).href);
const NOTES = JSON.parse(text('index.html').match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]).notes;

// 3D 파일에서 그림만 빼고 연다(Node에는 그림을 푸는 기능이 없다). 뼈대와 자세 표는 그대로다
function model() {
  const b = gunzipSync(Buffer.from(text('data/player.txt'), 'base64')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
  delete j.images; delete j.textures; delete j.samplers; j.extensionsUsed = j.extensionsRequired = ['KHR_mesh_quantization'];
  j.materials = j.materials.map((m) => ({ name: m.name }));
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const h = Buffer.from(b.subarray(0, 20)), out = Buffer.concat([h, s, b.subarray(20 + n)]); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(s.length, 12);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}
const open = () => loadAjaeng(model(), { soft: false, shadow: false }), player = await open(), old = await open();      // old: 기존 두 탭의 움직임을 견줄 때만 쓴다
let groups = 0;
const group = (title, run) => { try { run(); groups++; } catch (e) { console.error('맞지 않습니다: ' + title + '\n  ' + e.message); process.exit(1); } };

/** 목록을 1초에 fps번 화면을 그리는 것처럼 돌려, 때마다의 [초, 음높이, 앱이 내는 세기, 활의 방향]을 적는다 */
function trace(list, beat, { fps = 60, lead = 0, until = Infinity } = {}) {
  const out = [], heard = []; let done = false;
  player.sequence(list, { beat, lead, onNote: (name, k) => heard.push([k, name, player.time]), onEnd: () => (done = true) });
  const early = -player.time;
  while (!done && player.time < until) { player.tick(1 / fps); if (player.time !== null) out.push([player.time, player.midi, player.sounding ? player.gain : 0, Math.sign(player.state.v)]); }
  return { out, heard, early };
}
/** 음마다 소리가 난 때, 방향, 가운데의 세기, 앞의 조용한 시간을 잰다 */
function measure(list, beat, t, fps = 60) {
  let at = 0; return list.map((x, k) => {
    if (x.rest) { const from = at; at += x.beats * beat; return { rest: true, silent: t.out.every((r) => r[0] < from + 0.02 || r[0] > from + x.beats * beat - 0.02 || r[2] === 0) }; }
    const from = at, to = (at += x.beats * beat), midi = NOTES.find((n) => n.name === x.note).midi, on = t.out.find((r) => r[0] > from - 0.15 && r[2] >= 0.1 && r[3] === x.bow && Math.abs(r[1] - midi) < 0.3);
    const mid = t.out.filter((r) => r[0] > from + 0.4 * (to - from) && r[0] < from + 0.7 * (to - from)), around = k && !list[k - 1].rest ? t.out.filter((r) => r[0] > from - 0.4 && r[0] < Math.min(to, from + 0.3)) : []; let run = 0, quiet = 0;
    for (const r of around) { run = r[2] < 0.1 ? run + 1 : 0; quiet = Math.max(quiet, run / fps); }
    return { note: x.note, late: on ? on[0] - from : NaN, right: mid.every((r) => r[3] === x.bow && Math.abs(r[1] - midi) < 0.05), gain: Math.min(...mid.map((r) => r[2])), quiet, skip: k > 0 && !list[k - 1].rest && Math.abs(NOTES.find((n) => n.name === list[k - 1].note).string - NOTES.find((n) => n.name === x.note).string) > 1 };
  });
}
const songs = SONGS.map((s) => ({ ...s, read: readSong(s, SONG_SETUP[s.id].tonic, NOTES) })), all = [];

group('곡: 모든 음이 적힌 방향의 활로 제때 나고, 줄을 바꿀 때 소리가 끊기지 않는다', () => {
  for (const s of songs) for (const speed of SPEEDS) for (const fps of [60, 30]) {
    const beat = secondsPerBeat(s.bpm, speed), list = toSequence(playPlan(s.read, { index: 0 }), beat), t = trace(list, beat, { fps }), m = measure(list, beat, t, fps), where = `${s.title} ${speed * 100}% (1초에 ${fps}번)`;
    assert.deepEqual(t.heard.map((h) => h[1]), list.map((x) => x.note), where + ': onNote의 차례');
    m.forEach((x, k) => {
      assert.ok(x.right, `${where}: ${k + 1}째 음 ${x.note}의 활 방향이나 음높이가 다릅니다`);
      assert.ok(x.late > -0.05 && x.late < 0.1, `${where}: ${k + 1}째 음 ${x.note}이 ${x.late.toFixed(3)}초 어긋나 납니다`);
      assert.ok(x.quiet <= (x.skip ? 0.13 : 0.07), `${where}: ${k + 1}째 음 ${x.note} 앞에서 ${x.quiet.toFixed(2)}초 조용합니다`);
      assert.ok(x.gain > 0.5, `${where}: ${k + 1}째 음 ${x.note}이 너무 약합니다 (${x.gain.toFixed(2)})`);
    });
    if (fps === 60) all.push(...m);
  }
});

group('줄 반복과 어려운 곳: 바퀴가 바뀔 때도 박과 방향이 이어진다', () => {
  for (const s of songs) {
    const beat = secondsPerBeat(s.bpm, 0.7), plans = s.read.lines.map(([from]) => playPlan(s.read, { index: from, loopLine: true })).concat(hardSpots(s.read).map((spot) => playPlan(s.read, { index: 0, spot })));
    for (const plan of plans) {
      const three = toSequence(plan, beat).slice(0, (plan.list.length + (plan.rest ? 1 : 0)) * 3), m = measure(three, beat, trace(three, beat));
      m.forEach((x, k) => assert.ok(x.rest ? x.silent : x.right && x.quiet <= 0.13 && x.late < 0.1 && x.gain > 0.5, `${s.title}: 되풀이의 ${k + 1}째 ${x.rest ? '쉼' : '음 ' + x.note}`));
    }
  }
});

group('예비 박: 세는 동안 소리가 없고, 첫 음 전에 손과 활이 자리를 잡는다', () => {
  for (const s of songs) for (const index of [0, 1]) {
    const beat = secondsPerBeat(s.bpm, 0.5), list = toSequence(playPlan(s.read, { index }), beat); player.note('솔2', { now: true, bow: false });
    player.sequence(list, { beat, lead: s.beats * beat }); let still = null;
    while (player.time < -1 / 60) { player.tick(1 / 60); assert.equal(player.gain, 0, s.title + ': 세는 동안 소리가 납니다'); if (player.time > -0.1) { assert.ok(!player.state.move && !player.state.cross, s.title + ': 첫 음 전에 자리를 잡지 못했습니다'); assert.equal(player.name, list[0].note); still ??= player.state.S; assert.equal(player.state.S, still); } }
    player.stop(); for (let i = 0; i < 40; i++) player.tick(1 / 60);
  }
});

group('손이 움직이는 도중에 시작해도 첫 음이 제때, 적힌 방향으로 난다', () => {
  const names = player.names; let k = 0;
  for (const from of names) for (const bow of [1, -1]) {
    const to = names[(k * 7 + 3) % names.length]; player.stop(); player.note(from, { bow: k % 2 === 0 }); for (let i = 0; i < (k * 5) % 23; i++) player.tick(1 / 60);
    const list = [{ note: to, beats: 1.5, bow }], [m] = measure(list, 1, trace(list, 1)); k++; assert.ok(m.right && m.late < 0.1, `${from}에서 ${to}: ${m.late}`);
  }
});

let slow = 0;
group('한 음씩: 적힌 방향으로 켜고, 누른 뒤 1초 안에 소리가 난다', () => {
  for (const s of songs) s.read.notes.forEach((x, i) => {
    const t = trace([{ note: x.note.name, beats: ONE_SEC, bow: bowAt(i) }], 1), [m] = measure([{ note: x.note.name, beats: ONE_SEC, bow: bowAt(i) }], 1, t);
    assert.ok(m.right && m.gain > 0.9, `${s.title}: ${i + 1}째 음 ${x.note.name}`); slow = Math.max(slow, t.early + m.late);
  });
  assert.ok(slow < 1, `가장 늦은 음이 ${slow.toFixed(2)}초`);
});

group('기존 두 탭: 방향을 적지 않은 음은 전과 똑같이 움직인다', () => {
  // 고치기 전의 모듈(85bc225)로 받아 적은 값: [음높이, 세기, 활의 자리(m), 활의 기울기(도), 누른 깊이(cm)]
  const was = [[64,0,0.273,-11.529,2.142],[67,1,0.282,-18.7,0],[67,1,0.3,-18.7,0],[67,1,0.319,-18.7,0],[67,1,0.337,-18.7,0],[67,1,0.355,-18.7,0],[67,0,0.364,-18.7,0],[64,1,0.357,-11.529,2.142],[64,1,0.337,-11.529,2.142],[64,1,0.318,-11.529,2.142],[64,1,0.299,-11.529,2.142],[62,0,0.287,-10.387,0],[57,0,0.287,5.899,1.982],[57,0.6,0.277,5.899,1.982],[56.954,0.6,0.267,5.899,1.956],[55.954,0.6,0.257,5.899,1.322],[56.118,0,0.252,5.899,1.439],[60,0,0.274,-3.302,0]];
  const now = [], run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { old.tick(1 / 60); if (i % 20 === 10) now.push([old.midi, old.gain, old.state.S, old.state.angle, old.state.h * 100]); } }, one = (note, ornament, beats) => old.sequence([{ note, ornament, beats }], { beat: 1 });
  one('솔4', '', 2.4); run(2); one('미4', '', 2.4); run(1.7); one('라3', '농현', 3.6); run(1.7); old.stop(); run(0.5); old.note('도4', { now: true, bow: false }); run(0.2);
  was.forEach((a, i) => a.forEach((v, j) => assert.ok(Math.abs(v - now[i][j]) < 0.002, `${i + 1}째 때의 ${['음높이', '세기', '활의 자리', '활의 기울기', '깊이'][j]}: 전 ${v}, 지금 ${now[i][j]}`)));
});

const near = all.filter((x) => !x.skip), skip = all.filter((x) => x.skip), most = (list, key) => Math.max(...list.map((x) => x[key])).toFixed(2);
console.log(`모두 맞습니다: 곡 ${SONGS.length}개 × 빠르기 ${SPEEDS.length}가지 × 화면 두 가지, 검사 ${groups}묶음\n  가장 긴 조용한 틈 ${most(near, 'quiet')}초(줄을 건너뛸 때 ${most(skip, 'quiet')}초), 가장 늦은 소리 ${most(all, 'late')}초, 가장 약한 음의 세기 ${Math.min(...all.map((x) => x.gain)).toFixed(2)}, 한 음씩에서 가장 늦은 소리 ${slow.toFixed(2)}초`);
