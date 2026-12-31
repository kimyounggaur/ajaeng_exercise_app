// 곡 연습의 계산: 곡 읽기, 활 방향, 두 운지 견주기, 어려운 곳, 재생 계획, 안내 문장, 박의 시간.
// 화면과 소리와 3D를 모르는 함수만 둔다. 검사(tests/check.mjs, tests/bow.mjs)도 이 파일을 쓴다.
import { cmDepth } from './follow.js';

const SOLFEGE = ['도', '도♯', '레', '레♯', '미', '파', '파♯', '솔', '솔♯', '라', '라♯', '시'];

// ── 값 ──
export const SPEEDS = [0.5, 0.7, 1];     // 빠르기
export const GUIDE = 0.45;               // 따라 켜기에서 길잡이 소리의 크기
export const START = 0.25;               // 예비 박의 첫 딱 소리 앞에 두는 틈(초)
export const SPOT_BEATS = 2;             // 어려운 곳에서 한 음의 박 수
export const ONE_SEC = 2;                // 한 음씩에서 한 음의 길이(초)
export const LOOP_SEC = 600;             // 되풀이는 멈출 때까지 하되 많아야 이만큼(초)
export const PLAIN = 0.9;                // 3D가 없을 때의 소리 세기(지금 앱의 값과 같다)

// ── 곡 읽기 ──
// 적힌 계이름 → 으뜸음에서의 반음 수 → 으뜸음 + 반음 수 → 음 표의 음. all: index.html에 든 음 표(D.notes)
// 값: notes[{ note, midi, beat, dur, line, bar, index }], lines[[처음, 끝 다음]], bars[마디마다 박의 합], beats
export function readSong(song, tonic, all) {
  const notes = [], lines = [], bars = [];
  let beat = 0;
  song.lines.forEach((text, line) => {
    const from = notes.length;
    for (const barText of text.split('|')) {
      let sum = 0;
      for (const token of barText.trim().split(/\s+/)) {
        const [rawName, rawDur] = token.split(':');
        let name = rawName, octave = 0;
        while (name.startsWith('낮은')) { octave -= 12; name = name.slice(2); }
        while (name.startsWith('높은')) { octave += 12; name = name.slice(2); }
        const degree = SOLFEGE.indexOf(name), dur = rawDur === undefined ? 1 : Number(rawDur);
        if (degree < 0 || !(dur > 0)) throw new Error(`${song.title}: 읽을 수 없는 음입니다 (${token})`);
        const midi = tonic + degree + octave, note = all.find((n) => n.midi === midi && n.state !== 'out');
        if (!note) throw new Error(`${song.title}: 이 아쟁으로 낼 수 없는 높이입니다 (${token})`);
        notes.push({ note, midi, beat, dur, line, bar: bars.length, index: notes.length });
        beat += dur;
        sum += dur;
      }
      bars.push(sum);
    }
    lines.push([from, notes.length]);
  });
  return { notes, lines, bars, beats: beat };
}
// 곡이 쓰는 음들(낮은 음부터). 화면이 이 음들의 줄을 모두 담도록 카메라를 놓을 때도 쓴다
export const notesOf = (read) => [...new Set(read.notes.map((n) => n.note))].sort((a, b) => a.midi - b.midi);

// ── 계이름 칸 ──
// 글자, 아래에 점을 찍을지(도3~시3), 위에 점을 찍을지(도5부터), 줄 번호, 누르는 음인지
export const cellOf = (n) => ({ text: n.sol, low: n.oct <= 3, high: n.oct >= 5, string: n.string, pressed: n.semis > 0 });

// ── 활 방향 ──
// 1은 당김, -1은 밀기. 한 음에 한 활, 당김부터 번갈아. 곡의 처음부터 센 차례로 정한다
export const BOW_KO = { 1: '당김', '-1': '밀기' };
export const BOW_MARK = { 1: '당', '-1': '밀' };
export const bowAt = (index) => (index % 2 ? -1 : 1);
// 재생 계획(playPlan)의 k째 음을 pass째 바퀴(0부터)에 켜는 방향. 되풀이할 때는 쉬지 않고 이어서 번갈아 켜므로,
// 음의 수가 홀수인 줄은 바퀴마다 방향이 뒤집힌다
export const bowOf = (plan, k, pass = 0) => ((pass * plan.list.length + k) % 2 ? -plan.firstBow : plan.firstBow);

// ── 두 운지 견주기 ──
// string: 줄이 바뀌는가, skip: 사이의 줄을 건너뛰는가, press: 새로 누르거나 깊이를 바꾸는가, score: 어려움
export function change(a, b) {
  const string = a.string !== b.string, skip = Math.abs(a.string - b.string) > 1, press = a !== b && b.semis > 0;
  return { string, skip, press, score: (string ? 2 : 0) + (skip ? 1 : 0) + (press ? 1 : 0) };
}

// ── 어려운 곳 ──
// 어려움이 3 이상인 짝(줄을 바꾸면서 새로 누르거나, 줄을 건너뛰는 곳)을 어려운 순, 자주 나오는 순, 먼저 나오는 순으로 많아야 most개 고른다.
// 방향만 다른 짝(솔→미, 미→솔)은 하나로 치고, 더 어려운 쪽을 앞에 둔다. times는 두 방향을 더한 횟수
export const pairKey = (a, b) => [a.midi, b.midi].sort((x, y) => x - y).join('-');
export function hardSpots(read, most = 3) {
  const found = new Map();
  for (let i = 1; i < read.notes.length; i++) {
    const a = read.notes[i - 1].note, b = read.notes[i].note;
    if (a === b) continue;
    const key = pairKey(a, b), seen = found.get(key), c = change(a, b);
    if (!seen) found.set(key, { a, b, key, ...c, times: 1, at: i });
    else { seen.times++; if (c.score > seen.score) Object.assign(seen, { a, b, ...c }); }
  }
  return [...found.values()].filter((s) => s.score >= 3).sort((x, y) => y.score - x.score || y.times - x.times || x.at - y.at).slice(0, most);
}
// 짝 아래에 적는 글
export const spotText = (s) => [s.skip ? '줄 건너뛰기' : s.string ? '줄 바꾸기' : '', s.press ? '새로 누르기' : ''].filter(Boolean).join(', ');

// ── 재생 계획 ──
// 어려운 곳이면 두 음을 2박씩(멈출 때까지), 줄 반복이면 지금 줄(멈출 때까지), 아니면 지금 음부터 끝까지(한 번).
// 값: list[{ note, at(이 재생의 처음부터의 박), dur, index? }], rest(되풀이 끝에 쉬는 박), beats(쉼까지 더한 한 바퀴의 박), cycle, first(화면이 가 있을 음), firstBow
// 줄 끝의 음과 줄 처음의 음이 서로 다른 줄의 누르는 음이면(아리랑 2, 6줄의 라3 → 미4) 손을 옮기는 동안 소리를 낼 수 없으므로 한 박 쉬고 다시 시작한다
export function playPlan(read, { index, loopLine = false, spot = null }) {
  const { notes, lines } = read;
  if (spot) return { list: [spot.a, spot.b].map((note, k) => ({ note, at: k * SPOT_BEATS, dur: SPOT_BEATS })), rest: 0, beats: 2 * SPOT_BEATS, cycle: true, first: index, firstBow: 1 };
  let from = index, to = notes.length;
  if (loopLine) [from, to] = lines[notes[index].line];
  else if (from >= notes.length - 1) from = 0;
  const start = notes[from].beat, last = notes[to - 1], a = last.note, b = notes[from].note, rest = loopLine && a.string !== b.string && a.semis && b.semis ? 1 : 0;
  return {
    list: notes.slice(from, to).map((n) => ({ note: n.note, at: n.beat - start, dur: n.dur, index: n.index })),
    rest, beats: last.beat + last.dur - start + rest, cycle: loopLine, first: from, firstBow: bowAt(from),
  };
}
// 3D 모듈의 sequence에 넘기는 목록. 되풀이는 같은 줄을 짝수 바퀴만큼 이어 적어 끊김 없이 돈다
export function toSequence(plan, beatSec) {
  const passes = plan.cycle ? 2 * Math.ceil(LOOP_SEC / (2 * plan.beats * beatSec)) : 1, out = [];
  for (let pass = 0; pass < passes; pass++) {
    plan.list.forEach((x, k) => out.push({ note: x.note.name, beats: x.dur, bow: bowOf(plan, k, pass) }));
    if (plan.rest) out.push({ rest: true, beats: plan.rest });
  }
  return out;
}
// sequence가 onNote로 알려 주는 차례 i가 계획의 몇째 음, 몇째 바퀴인지
export const placeOf = (plan, i) => { const n = plan.list.length + (plan.rest ? 1 : 0); return { k: i % n, pass: Math.floor(i / n) }; };

// ── 박과 시간 ──
export const secondsPerBeat = (bpm, speed) => 60 / (bpm * speed);
// 3D가 없거나 움직임을 줄인 기기: 첫 음이 난 뒤 t초에 켜고 있는 음. 끝났으면 null
export function playingAt(plan, t, beatSec) {
  if (t < 0) return null;
  const round = plan.beats * beatSec, pass = plan.cycle ? Math.floor(t / round) : 0, u = t - pass * round;
  if (u >= round || t >= (plan.cycle ? LOOP_SEC : Infinity)) return null;
  let k = plan.list.length - 1;
  while (k > 0 && u < plan.list[k].at * beatSec - 1e-9) k--;
  const x = plan.list[k], from = x.at * beatSec, sec = x.dur * beatSec;
  return { k, pass, note: x.note, bow: bowOf(plan, k, pass), gain: u - from < sec - Math.min(0.06, sec * 0.18) ? PLAIN : 0 };      // 음의 끝을 조금 비워 음과 음이 나뉘어 들리게 한다. 쉬는 박에도 0이다
}

// ── 안내 문장 ── 음 이름과 깊이는 앱이 쓰는 말 그대로(미4, 2cm쯤)
export function preview(note, next) {
  if (!next) return '마지막 음입니다.';
  if (note === next) return `다음도 ${next.name}입니다. 왼손은 그대로 두고 활만 바꿉니다.`;
  const head = `다음은 ${next.name}입니다.`, k = `${next.string}번 줄`;
  if (note.string !== next.string) return next.semis ? `${head} ${k}로 옮겨 ${cmDepth(next.depth)} 누릅니다.` : `${head} ${k}로 옮겨 누르지 않고 켭니다.`;
  if (!next.semis) return `${head} 같은 ${k}에서 누르던 손을 놓습니다.`;
  return `${head} 같은 ${k}을 ${note.semis ? (next.semis > note.semis ? '더 깊이, ' : '더 얕게, ') : ''}${cmDepth(next.depth)} 누릅니다.`;
}
// 예비 박을 세는 동안의 글
export const countIn = (first, bow) => `곧 시작합니다. 첫 음은 ${first.name}, ${bow > 0 ? '당기는' : '미는'} 활입니다.`;
// 끝까지 켰을 때의 글. speed: 방금 켠 빠르기
export const finished = (speed) => { const next = SPEEDS[SPEEDS.indexOf(speed) + 1]; return next ? `끝까지 켰습니다. 다음에는 ${next * 100}%로 해 보세요.` : '제 빠르기로 끝까지 켰습니다.'; };
