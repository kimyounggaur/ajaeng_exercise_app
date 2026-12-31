// 곡 자료와 계산이 음 표와 맞는지 본다. 실행: node tests/check.mjs (저장소의 맨 위 폴더에서, Node 22 이상)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SONGS, SONG_SETUP } from '../js/songs.js';
import {
  LOOP_SEC, PLAIN, bowAt, bowOf, cellOf, change, countIn, finished, hardSpots, notesOf, pairKey, placeOf, playPlan, playingAt,
  preview, readSong, secondsPerBeat, spotText, toSequence,
} from '../js/score.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const NOTES = JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]).notes;
const N = (name) => NOTES.find((n) => n.name === name);
const read = (id) => readSong(SONGS.find((s) => s.id === id), SONG_SETUP[id].tonic, NOTES);
let groups = 0;
const group = (title, run) => { try { run(); groups++; } catch (e) { console.error('맞지 않습니다: ' + title + '\n  ' + e.message); process.exit(1); } };

group('음 표: 낼 수 있는 음이 37개이고, 음높이와 줄이 맞다', () => {
  const ok = NOTES.filter((n) => n.state !== 'out'), open = [43, 48, 50, 55, 60, 62, 67, 72];
  assert.equal(ok.length, 37);
  for (const n of ok) assert.equal(n.midi, open[n.string - 1] + n.semis, n.name);
});

group('곡: id가 겹치지 않고, 곡마다 조와 원곡이 있다', () => {
  assert.equal(new Set(SONGS.map((s) => s.id)).size, SONGS.length);
  assert.deepEqual(Object.keys(SONG_SETUP).sort(), SONGS.map((s) => s.id).sort());
  for (const s of SONGS) {
    assert.ok(s.origin.trim(), s.title + ': 원곡이 비었습니다');
    assert.ok(s.bpm > 0 && s.beats > 0, s.title + ': 빠르기나 박자가 잘못되었습니다');
  }
});

group('곡: 시험 음(반음)이 없고, 마디마다 박이 맞고, 누른 채 다른 줄의 누르는 음으로 가지 않는다', () => {
  for (const s of SONGS) {
    const r = read(s.id);
    for (const x of r.notes) assert.equal(x.note.state, 'have', `${s.title}: 선생님 확인 전의 시험 음 ${x.note.name}`);
    r.bars.forEach((sum, bar) => assert.ok(Math.abs(sum - s.beats) < 1e-9, `${s.title}: ${bar + 1}째 마디의 박이 ${sum}`));
    assert.equal(r.lines.length, s.lines.length);
    r.notes.forEach((x, i) => { const a = r.notes[i - 1]?.note; if (a) assert.ok(!(a.string !== x.note.string && a.semis && x.note.semis), `${s.title}: ${a.name}에서 ${x.note.name}로 갈 때 소리가 끊깁니다`); });
    assert.ok(hardSpots(r).length >= 1 && hardSpots(r).length <= 3);
  }
});

group('곡: 읽을 수 없는 음과 낼 수 없는 높이는 곡 이름과 그 글을 알려 준다', () => {
  const bad = (line, tonic = 60) => () => readSong({ ...SONGS[0], lines: [line] }, tonic, NOTES);
  assert.throws(bad('미 레 도♭ 레 | 미 미 미:2'), /비행기: 읽을 수 없는 음입니다 \(도♭\)/);
  assert.throws(bad('미:0 레'), /읽을 수 없는 음입니다 \(미:0\)/);
  assert.throws(bad('높은라 도 레 미'), /비행기: 이 아쟁으로 낼 수 없는 높이입니다 \(높은라\)/);
  assert.throws(bad('낮은도 도 레 미', 48), /낼 수 없는 높이입니다 \(낮은도\)/);
});

group('곡: 크기와 쓰는 음, 줄 바꿈과 누르는 음의 수', () => {
  const facts = Object.fromEntries(SONGS.map((s) => {
    const r = read(s.id), turns = r.notes.filter((x, i) => i && r.notes[i - 1].note.string !== x.note.string).length;
    return [s.id, [r.notes.length, r.bars.length, r.beats, turns, r.notes.filter((x) => x.note.semis).length, notesOf(r).map((n) => n.name).join(' ')]];
  }));
  assert.deepEqual(facts, {
    airplane: [25, 8, 32, 7, 10, '도4 레4 미4 솔4'],
    butterfly: [54, 16, 64, 15, 28, '도4 레4 미4 파4 솔4'],
    twinkle: [42, 12, 48, 11, 20, '도4 레4 미4 파4 솔4 라4'],
    ode: [30, 8, 32, 9, 13, '도4 레4 미4 파4 솔4'],
    arirang: [57, 16, 48, 28, 17, '솔3 라3 도4 레4 미4 솔4'],
  });
});

group('두 운지 견주기와 어려운 곳', () => {
  assert.deepEqual(change(N('솔4'), N('미4')), { string: true, skip: false, press: true, score: 3 });
  assert.deepEqual(change(N('미4'), N('솔4')), { string: true, skip: false, press: false, score: 2 });
  assert.deepEqual(change(N('도4'), N('솔4')), { string: true, skip: true, press: false, score: 3 });
  assert.deepEqual(change(N('미4'), N('파4')), { string: false, skip: false, press: true, score: 1 });
  assert.equal(change(N('미4'), N('미4')).score, 0);
  const spots = (id) => hardSpots(read(id)).map((s) => `${s.a.name}·${s.b.name} (${spotText(s)}) x${s.times}`);
  assert.deepEqual(spots('airplane'), ['솔4·미4 (줄 바꾸기, 새로 누르기) x2']);
  assert.deepEqual(spots('butterfly'), ['솔4·미4 (줄 바꾸기, 새로 누르기) x7', '도4·미4 (줄 바꾸기, 새로 누르기) x2']);
  assert.deepEqual(spots('twinkle'), ['솔4·파4 (줄 바꾸기, 새로 누르기) x4', '도4·솔4 (줄 건너뛰기) x3']);
  assert.deepEqual(spots('ode'), ['솔4·파4 (줄 바꾸기, 새로 누르기) x4']);
  assert.deepEqual(spots('arirang'), ['도4·라3 (줄 바꾸기, 새로 누르기) x9', '도4·솔4 (줄 건너뛰기) x1', '솔4·미4 (줄 바꾸기, 새로 누르기) x1']);
  assert.equal(pairKey(N('솔4'), N('미4')), '64-67');
});

group('활 방향: 당김부터 번갈아, 되풀이할 때는 이어서', () => {
  assert.deepEqual([0, 1, 2, 3].map(bowAt), [1, -1, 1, -1]);
  const r = read('airplane'), whole = playPlan(r, { index: 0 });
  assert.deepEqual([whole.list.length, whole.beats, whole.cycle, whole.first, whole.firstBow], [25, 32, false, 0, 1]);
  whole.list.forEach((x, k) => assert.equal(bowOf(whole, k), bowAt(x.index)));
  const fourth = playPlan(r, { index: 3 });
  assert.deepEqual([fourth.first, fourth.firstBow, fourth.beats, fourth.list[0].at], [3, -1, 29, 0]);
  assert.equal(playPlan(r, { index: 24 }).first, 0, '마지막 음에서 시작하면 처음부터');
  const even = playPlan(r, { index: 9, loopLine: true }), odd = playPlan(r, { index: 0, loopLine: true });      // 둘째 줄은 음 6개, 첫 줄은 7개
  assert.deepEqual([even.first, even.list.length, even.beats, even.firstBow, bowOf(even, 0, 1)], [7, 6, 8, -1, -1]);
  assert.deepEqual([odd.list.length, bowOf(odd, 0, 0), bowOf(odd, 6, 0), bowOf(odd, 0, 1), bowOf(odd, 0, 2)], [7, 1, 1, -1, 1]);
  const [spot] = hardSpots(r), loop = playPlan(r, { index: 3, spot });
  assert.deepEqual(loop.list.map((x) => [x.note.name, x.at, x.dur]), [['솔4', 0, 2], ['미4', 2, 2]]);
  assert.deepEqual([loop.beats, loop.cycle, bowOf(loop, 0, 3), bowOf(loop, 1, 3)], [4, true, 1, -1]);
  const rests = SONGS.map((s) => { const q = read(s.id); return q.lines.map(([from]) => playPlan(q, { index: from, loopLine: true }).rest).join(''); });
  assert.deepEqual(rests, ['0000', '00000000', '000000', '0000', '01000100'], '누르는 음에서 다른 줄의 누르는 음으로 되돌아가는 줄(아리랑 2, 6줄)만 한 박 쉰다');
});

group('3D 모듈에 넘기는 목록: 방향이 처음부터 끝까지 번갈아이고, 되풀이는 짝수 바퀴', () => {
  const r = read('airplane'), once = toSequence(playPlan(r, { index: 0 }), 0.6), odd = playPlan(r, { index: 0, loopLine: true }), many = toSequence(odd, 0.6);
  assert.deepEqual(once.slice(0, 2), [{ note: '미4', beats: 1, bow: 1 }, { note: '레4', beats: 1, bow: -1 }]);
  assert.equal(once.length, 25);
  assert.ok(many.every((x, i) => x.bow === (i % 2 ? -1 : 1)));
  assert.equal((many.length / odd.list.length) % 2, 0);
  assert.ok(many.reduce((t, x) => t + x.beats * 0.6, 0) >= LOOP_SEC);
  const second = playPlan(read('arirang'), { index: 8, loopLine: true }), list = toSequence(second, 0.75);
  assert.deepEqual(list.slice(7, 10), [{ note: '라3', beats: 0.5, bow: -1 }, { rest: true, beats: 1 }, { note: '미4', beats: 1, bow: 1 }]);
  assert.deepEqual([placeOf(second, 7), placeOf(second, 9), placeOf(odd, 7)], [{ k: 7, pass: 0 }, { k: 0, pass: 1 }, { k: 0, pass: 1 }]);
});

group('안내 문장', () => {
  const say = (a, b) => preview(N(a), b ? N(b) : null);
  assert.equal(say('도4', '레4'), '다음은 레4입니다. 6번 줄로 옮겨 누르지 않고 켭니다.');
  assert.equal(say('솔4', '미4'), '다음은 미4입니다. 6번 줄로 옮겨 2cm쯤 누릅니다.');
  assert.equal(say('레4', '미4'), '다음은 미4입니다. 같은 6번 줄을 2cm쯤 누릅니다.');
  assert.equal(say('미4', '파4'), '다음은 파4입니다. 같은 6번 줄을 더 깊이, 2.5cm쯤 누릅니다.');
  assert.equal(say('파4', '미4'), '다음은 미4입니다. 같은 6번 줄을 더 얕게, 2cm쯤 누릅니다.');
  assert.equal(say('미4', '레4'), '다음은 레4입니다. 같은 6번 줄에서 누르던 손을 놓습니다.');
  assert.equal(say('미4', '미4'), '다음도 미4입니다. 왼손은 그대로 두고 활만 바꿉니다.');
  assert.equal(say('도4', null), '마지막 음입니다.');
  assert.equal(countIn(N('미4'), 1), '곧 시작합니다. 첫 음은 미4, 당기는 활입니다.');
  assert.equal(finished(0.5), '끝까지 켰습니다. 다음에는 70%로 해 보세요.');
  assert.equal(finished(1), '제 빠르기로 끝까지 켰습니다.');
  assert.deepEqual(cellOf(N('라3')), { text: '라', low: true, high: false, string: 4, pressed: true });
});

group('박의 시간과, 3D가 없을 때 지금 켜는 음', () => {
  assert.equal(secondsPerBeat(100, 0.5), 1.2);
  const r = read('airplane'), p = playPlan(r, { index: 0 }), at = (t) => { const x = playingAt(p, t, 0.6); return x && [x.note.name, x.bow, x.gain]; };
  assert.equal(at(-0.1), null);
  assert.deepEqual(at(0), ['미4', 1, PLAIN]);
  assert.deepEqual(at(0.56), ['미4', 1, 0]);
  assert.deepEqual(at(0.6), ['레4', -1, PLAIN]);
  assert.deepEqual(at(19), ['도4', 1, PLAIN]);
  assert.equal(at(19.2), null);
  const line = playPlan(r, { index: 0, loopLine: true });
  assert.deepEqual([playingAt(line, 4.8, 0.6).bow, playingAt(line, 4.8, 0.6).pass, playingAt(line, 9.6, 0.6).bow], [-1, 1, 1]);
});

console.log(`모두 맞습니다: 음 ${NOTES.length}개, 곡 ${SONGS.length}개, 검사 ${groups}묶음`);
