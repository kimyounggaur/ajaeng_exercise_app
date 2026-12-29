// 음계 따라 하기의 차례와 안내 글. 화면이나 3D 코드에 기대지 않는다. 음을 켜는 일(play)과 화면을 고치는 일(change)은 app.js가 맡는다
//   누르기: 들려주기(show) → 기다리기(ask) → 맞음(right) → 다음 음 … → 끝(end)
//   악기로: 들려주기(show) → 켤 시간(turn) → 다음 음 … → 끝(end)
// 다음 음을 들려주기 전에 먼저 누르면 들려주지 않고 넘어간다

/** ids는 올라가는 차례의 음, strings는 판에 그릴 줄 */
export const SCALES = [
  { id: "open", name: "열린 줄", about: "솔2~도5", ids: ["G2", "C3", "D3", "G3", "C4", "D4", "G4", "C5"], strings: [1, 2, 3, 4, 5, 6, 7, 8] },
  { id: "c4", name: "도 음계", about: "도4~도5", ids: ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"], strings: [5, 6, 7, 8] },
  { id: "five", name: "다섯 음 음계", about: "도4~도5", ids: ["C4", "D4", "E4", "G4", "A4", "C5"], strings: [5, 6, 7, 8] },
  { id: "c3", name: "낮은 도 음계", about: "도3~도4", ids: ["C3", "D3", "E3", "F3", "G3", "A3", "B3", "C4"], strings: [2, 3, 4, 5] },
  { id: "g2", name: "가장 낮은 음", about: "솔2~솔3", ids: ["G2", "A2", "B2", "C3", "D3", "E3", "F3", "G3"], strings: [1, 2, 3, 4] },
  { id: "s8", name: "8번 줄 하나로", about: "도5~솔5", ids: ["C5", "D5", "E5", "F5", "G5"], strings: [8] },
];
const SEC = { show: 2, right: 1.4, showPlay: 2.4, turn: 3.2 }, WAIT = 5000;      // 한 음의 길이(초), 답이 없을 때 자리를 알려 주기까지(1/1000초)
/** 음 이름에 맞는 조사. 이름이 숫자로 끝나므로 숫자를 읽은 소리를 따른다: 3(삼)만 받침이 있다 */
export const cmDepth = (mm) => `${Math.round(mm / 5) * 5 / 10}cm쯤`;   // 깊이는 0.5cm 단위로 적는다 (2026-12-27)
const and = (n, a, b) => n.name + (n.oct === 3 ? a : b), eun = (n) => and(n, "은", "는"), eul = (n) => and(n, "을", "를"), dep = (n) => cmDepth(n.depth);
const how = (n) => (n.semis ? `${n.string}번 줄을 ${dep(n)} 누릅니다` : `${n.string}번 줄을 누르지 않고 켭니다`), spot = (n) => (n.semis ? `${n.string}번 줄을 ${dep(n)} 누른 음` : `${n.string}번 줄을 누르지 않은 음`);

export class Follow {
  /** notes: 음 표. play(음, { sec, quiet, soon, done }): 한 음을 켜고 끝나면 done을 부른다. stop(): 멈춘다. change(): 화면을 고친다 */
  constructor(notes, { play, stop, change }) { this.byId = new Map(notes.map((n) => [n.id, n])); Object.assign(this, { play, stop, change, way: "touch", scale: null, up: true, part: false, list: [], marks: [], i: 0, finished: new Set() }); this.#idle(); }
  #idle() { clearTimeout(this.timer); this.phase = "pick"; this.hint = false; this.bad = null; this.say = this.way === "touch" ? "음계를 고르면 한 음씩 켜 보입니다. 듣고 같은 음을 누르세요." : "한 음씩 켜 보인 뒤 악기로 켤 시간을 둡니다. 화면은 누르지 않아도 됩니다."; }
  get running() { return this.phase !== "pick" && this.phase !== "end"; }
  /** 지금 차례의 음 */
  get note() { return this.list[this.i]; }
  /** 지금 누르면 맞는 음. 맞힌 음이 울리는 동안에는 그 다음 음이다 */
  get want() { return this.phase === "right" ? this.list[this.i + 1] ?? this.note : this.note; }
  /** 한 번에 누른 음의 수와 다시 볼 음 */
  get result() { const miss = this.list.filter((_, i) => this.marks[i]); return { all: this.list.length, ok: this.list.length - miss.length, miss }; }

  choose(way) { this.way = way; this.#idle(); this.change(); }
  /** only: 그 음들만 다시 한다 */
  start(id, up = true, only = null) {
    const scale = SCALES.find((s) => s.id === id); if (!scale) return;
    const a = scale.ids.map((x) => this.byId.get(x)), list = only ?? (up ? a : a.reverse());
    if (!list.length) { this.#idle(); this.change(); return; }
    this.scale = scale; this.up = up; this.part = !!only; this.list = list; this.marks = this.list.map(() => 0); this.i = 0; this.#show("잘 듣고 따라 하세요. ");
  }
  #show(lead = "") {
    clearTimeout(this.timer); const n = this.note, touch = this.way === "touch"; this.phase = "show"; this.hint = false; this.bad = null; this.say = `${lead}${eun(n)} ${how(n)}.`;
    this.play(n, { sec: touch ? SEC.show : SEC.showPlay, done: () => (touch ? this.#ask() : this.#turn()) }); this.change();
  }
  #ask() {
    const n = this.note; this.phase = "ask"; this.say = `이제 ${eul(n)} 누르세요.`; this.change();
    this.timer = setTimeout(() => { this.hint = true; this.say = `${eun(n)} ${spot(n)}입니다. 테두리가 빛나는 칸을 누르세요.`; this.change(); }, WAIT);
  }
  #turn() { const n = this.note; this.phase = "turn"; this.say = `이제 악기로 ${eul(n)} 켜세요. ${how(n)}.`; this.play(n, { sec: SEC.turn, quiet: true, soon: true, done: () => this.#next() }); this.change(); }
  /** 누른 음. n이 없거나 낼 수 없는 음이어도 된다 */
  press(n, name = n?.name) {
    if (!this.running || this.way !== "touch") return; const want = this.want;
    if (n === want && !(this.phase === "right" && this.i + 1 >= this.list.length)) { const ahead = this.phase === "right"; if (ahead) this.i++; this.#right(ahead); }
    else if (this.phase === "ask") { this.marks[this.i]++; this.bad = n ?? null; this.hint = true; clearTimeout(this.timer); this.say = compare(n, want, name); this.change(); }
    else if (this.phase === "show") { this.say = `먼저 들어 보세요. 지금은 ${want.name} 차례입니다.`; this.change(); }
  }
  #right(ahead) { clearTimeout(this.timer); const n = this.note; this.phase = "right"; this.hint = false; this.bad = null; this.say = `${ahead ? "들려주기 전에 맞혔습니다." : "맞았습니다."} ${eun(n)} ${spot(n)}입니다.`; this.play(n, { sec: SEC.right, soon: true, done: () => this.#next() }); this.change(); }
  #next() { this.i++; if (this.i < this.list.length) this.#show(); else this.#end(); }
  #end() {
    const { all, ok, miss } = this.result, back = this.up ? "내려오며" : "올라가며"; this.phase = "end"; if (!this.part) this.finished.add(this.scale.id);
    this.say = this.way === "play" ? `${all}음을 모두 들려드렸습니다. ${this.part ? "처음부터" : `이번에는 ${back}`} 켜 보세요.` : miss.length ? `다시 볼 음은 ${miss.map((n) => n.name).join(", ")}입니다. '틀린 음만'을 눌러 한 번 더 해 보세요.` : this.part ? "틀린 음을 모두 맞혔습니다. 처음부터 다시 해 보세요." : `이번에는 ${back} 해 보세요. 들려주기 전에 먼저 눌러도 됩니다.`; this.change();
  }
  again() { if (this.phase === "show" || this.phase === "ask") this.#show(); }
  pause() { if (!this.running) return; if (this.phase === "pause") { this.#show(); return; } clearTimeout(this.timer); this.stop(); this.phase = "pause"; this.say = `멈췄습니다. '이어서 하기'를 누르면 ${this.note.name}부터 다시 들려줍니다.`; this.change(); }
  /** 끝난 뒤의 단추: turn 거꾸로, full 처음부터, redo 다시, miss 틀린 음만 */
  after(act) { const s = this.scale.id; if (act === "turn") this.start(s, !this.up); else if (act === "full") this.start(s, this.up); else if (act === "miss") this.start(s, this.up, this.result.miss); else this.start(s, this.up, this.part ? this.list : null); }
  quit() { this.stop(); this.#idle(); this.change(); }
}

/** 잘못 누른 음과 찾는 음을 줄과 깊이로 견준다 */
export function compare(n, want, name) {
  if (!n || n.state === "out") return `${name}: 이 아쟁에 없는 음입니다. ${eun(want)} ${spot(want)}입니다.`;
  if (n.string !== want.string) return `${eun(n)} ${n.string}번 줄입니다. ${eun(want)} ${want.string}번 줄에서 찾으세요.`;
  if (!want.semis) return `${n.name}입니다. 같은 ${n.string}번 줄을 누르지 않아야 ${want.name}입니다.`;
  return `${n.name}입니다. 같은 ${n.string}번 줄을 ${want.semis > n.semis ? "더 깊이" : "더 얕게"}, ${dep(want)} 눌러야 ${want.name}입니다.`;
}
