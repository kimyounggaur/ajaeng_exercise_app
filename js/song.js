// 곡 연습의 화면과 차례: 듣기, 한 음씩, 어려운 곳, 따라 켜기.
// 박은 3D 모듈의 이어 켜기(player.sequence)가 센다. 여기서는 그 시각(player.time)을 읽어 글, 계이름 칸, 예비 박을 맞춘다.
// 3D를 열 수 없거나 움직임을 줄인 기기에서는 여기서 시간을 세고 소리와 글과 그림만 바꾼다.
import { SONGS, SONG_SETUP } from "./songs.js";
import {
  BOW_KO, BOW_MARK, GUIDE, ONE_SEC, SPEEDS, START, bowAt, bowOf, cellOf, countIn, finished, hardSpots, notesOf,
  pairKey, placeOf, playPlan, playingAt, preview, readSong, secondsPerBeat, spotText, toSequence,
} from "./score.js";

const LISTEN = 0, ONE = 1, SPOT = 2, ALONG = 3, SPEED = [0.7, 1, 0.5, 0.5], KEY = "ajaeng.song.v1", WAIT = 2000;      // WAIT: 소리가 준비되기를 기다리는 가장 긴 시간(1/1000초)

/** app: app.js가 넘기는 부품. $, notes(음 표), voice, still(움직임 줄이기), player()(3D, 없으면 null), begin()(하던 것을 멈추고 소리를 깨운다),
 *  hush()(멈춘다), show(음)(지금 음으로 삼는다), play(음, { sec, bow, done })(한 활), tone(값)(3D 없이 내는 소리), look()(카메라), paint()(화면을 고친다) */
export function createSong(app) {
  const { $, voice, still } = app, songs = [];
  for (const s of SONGS) try { songs.push({ ...s, ...SONG_SETUP[s.id], read: readSong(s, SONG_SETUP[s.id].tonic, app.notes) }); } catch (e) { console.error(e.message); }      // 읽을 수 없는 곡은 목록에서 뺀다
  let song = songs[0], step = LISTEN, i = 0, spots = [], spot = 0, loop = false, count = true, fresh = true, run = null, over = "", drawn = "", seq = 0;
  const speed = [...SPEED], notes = () => song.read.notes, now = () => notes()[i], line = () => now().line;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ song: song.id, step })); } catch {} };
  $("s-pick").innerHTML = songs.map((s) => `<option value="${s.id}">${s.title}</option>`).join("");
  $("s-pick").addEventListener("change", (e) => { stop(); choose(e.target.value); save(); });

  // ---- 자리 옮기기
  function choose(id) { song = songs.find((s) => s.id === id) ?? songs[0]; spots = hardSpots(song.read); spot = 0; $("s-pick").value = song.id; at(0); app.look(); }
  /** 소리 없이 그 음으로 간다 */
  function at(k) { i = k; fresh = true; over = ""; const n = step === SPOT && spots.length ? spots[spot].a : now().note; app.show(n); app.player()?.note(n.name, { bow: false, now: still }); app.paint(); }
  /** 한 음씩: 그 음을 적힌 방향으로 한 활 켠다 */
  function one(k) { stop(); i = (k + notes().length) % notes().length; fresh = false; voice.level(1); app.show(now().note); app.play(now().note, { sec: ONE_SEC, bow: bowAt(i) }); app.paint(); }

  // ---- 이어 켜기
  /** soon: 예비 박 없이(재생 중에 빠르기나 줄 반복을 바꾼 때) */
  function start(soon = false) {
    stop(); const plan = playPlan(song.read, { index: i, loopLine: loop && step !== SPOT, spot: step === SPOT ? spots[spot] : null }), me = ++seq;
    over = ""; if (step !== SPOT) i = plan.first; run = { plan, beat: secondsPerBeat(song.bpm, speed[step]), count: step === ALONG && count && !soon ? song.beats : 0, k: -1, pass: 0, clicked: 0, on: false, zero: null };
    app.begin(); voice.level(step === ALONG ? GUIDE : 1); app.show(plan.list[0].note); if (!voice.ready) app.player()?.note(plan.list[0].note.name, { bow: false, now: still }); app.paint();
    const until = performance.now() + WAIT, wait = () => { if (me !== seq || !run) return; if (!voice.ready && performance.now() < until) { requestAnimationFrame(wait); return; } go(); }; wait();
  }
  function go() {
    const { plan, beat, count } = run, lead = count ? count * beat + START : 0, player = app.player(); run.on = true;
    if (player && !still) player.sequence(toSequence(plan, beat), { beat, lead, onNote: (_, n) => { const { k, pass } = placeOf(plan, n); note(k, pass); }, onEnd: end });
    else { const me = seq, turn = () => { if (me !== seq || !run) return; tick(); requestAnimationFrame(turn); }; run.zero = performance.now() + Math.max(lead, 0.3) * 1000; turn(); }
    app.paint();
  }
  /** 화면마다 부른다(3D가 있으면 app.js의 frame이, 없으면 위의 turn이) */
  function tick() {
    if (!run?.on) return; const t = run.zero === null ? app.player()?.time : (performance.now() - run.zero) / 1000; if (t == null) return; const { count, beat, plan } = run;
    if (count) {
      while (run.clicked < count && t >= (run.clicked - count) * beat - 0.1) { voice.click((run.clicked - count) * beat - t, run.clicked === 0); run.clicked++; }      // 딱 소리는 0.1초 먼저 맡겨 두어 화면이 늦어도 제때 난다
      const n = t < 0 ? Math.floor(t / beat + 1e-6) + count + 1 : 0, text = n >= 1 ? String(n) : ""; if ($("beat").textContent !== text) $("beat").textContent = text;
    }
    if (run.zero === null || t < 0) return; const x = playingAt(plan, t, beat); if (!x) { app.tone(null); end(); return; }
    if (x.k !== run.k || x.pass !== run.pass) { note(x.k, x.pass); app.player()?.note(x.note.name, { bow: false, now: true }); } app.tone({ midi: x.note.midi, gain: x.gain, dir: x.bow, key: x.note.string });
  }
  /** 계획의 k째 음이 났다 */
  function note(k, pass) { run.k = k; run.pass = pass; const x = run.plan.list[k]; if (x.index !== undefined) i = x.index; app.show(x.note); app.paint(); }
  function end() { const done = step === ALONG && !run.plan.cycle; run = null; seq++; over = done ? finished(speed[step]) : ""; $("beat").textContent = ""; app.paint(); }
  function stop() { seq++; app.hush(); $("beat").textContent = ""; if (!run) return; run = null; app.paint(); }

  // ---- 화면
  const bow = () => (run ? bowOf(run.plan, Math.max(0, run.k), run.pass) : step === SPOT ? 1 : bowAt(i));
  function words() {
    if (over) return over; const plan = run?.plan;
    if (run && run.k < 0) return run.count ? countIn(plan.list[0].note, plan.firstBow) : `${plan.list[0].note.name}부터 켭니다.`;
    if (step === SPOT && !run) return spots.length ? `${spots[spot].a.name}와 ${spots[spot].b.name}를 두 박씩 오갑니다. ${preview(spots[spot].a, spots[spot].b)}`.replace(/3와/, "3과").replace(/3를/, "3을") : "이 곡에는 크게 바뀌는 곳이 없습니다.";
    const x = run ? plan.list[run.k].note : now().note, next = run ? plan.list[run.k + 1]?.note ?? (plan.cycle ? plan.list[0].note : null) : notes()[i + 1]?.note; return preview(x, next);
  }
  const label = (x, b, hard) => { const c = cellOf(x.note); return `${x.note.name}, ${c.string}번 줄, ${c.pressed ? "누르는 음" : "누르지 않는 음"}, ${BOW_KO[b]}, ${x.dur}박${hard ? ", 줄이 크게 바뀌는 곳" : ""}`; };
  /** 계이름 줄. 줄이나 활 방향이 바뀔 때만 새로 만들고, 그 밖에는 지금 칸의 표시만 옮긴다 */
  function strip() {
    const box = $("s-strip"), [from, to] = song.read.lines[line()], flip = run?.plan.cycle && step !== SPOT && bowOf(run.plan, i - from, run.pass) !== bowAt(i), key = [song.id, step === SPOT, line(), flip].join(), hard = new Set(spots.map((s) => s.key));
    if (key !== drawn) {
      drawn = key; box.className = step === SPOT ? "spots" : ""; box.setAttribute("role", step === SPOT ? "group" : "list"); box.setAttribute("aria-label", step === SPOT ? "먼저 연습할 곳" : "지금 줄의 계이름");
      if (step === SPOT) { box.style.gridTemplateColumns = ""; box.innerHTML = spots.map((s, k) => `<button data-spot="${k}"><b>${s.a.name} · ${s.b.name}</b><small>${spotText(s)}</small></button>`).join(""); }
      else {
        const list = notes().slice(from, to); box.style.gridTemplateColumns = list.map((x) => `minmax(26px,${x.dur}fr)`).join(" ");
        box.innerHTML = list.map((x, k) => { const c = cellOf(x.note), b = flip ? -bowAt(x.index) : bowAt(x.index), h = k > 0 && hard.has(pairKey(list[k - 1].note, x.note)); return `<div role="listitem" class="${[c.pressed && "press", k > 0 && x.bar !== list[k - 1].bar && "bar", h && "hard"].filter(Boolean).join(" ")}" aria-label="${label(x, b, h)}"><small>${c.string}</small><b class="${c.low ? "low" : c.high ? "high" : ""}">${c.text}</b><em>${BOW_MARK[b]}</em></div>`; }).join("");
      }
    }
    [...box.children].forEach((e, k) => { const cur = step === SPOT ? k === spot : k === i - from; e.classList.toggle("now", cur); if (step === SPOT) e.setAttribute("aria-pressed", cur); else { e.classList.toggle("done", k < i - from); if (cur) e.setAttribute("aria-current", "step"); else e.removeAttribute("aria-current"); } });
  }
  function paint() {
    const playing = !!run, last = song.read.lines.length - 1, show = { "s-back": step === ONE, "s-again": step === ONE, "s-speed": step !== ONE, "s-loop": step === LISTEN || step === ALONG, "s-count": step === ALONG };
    $("f-bow-t").textContent = "활 방향"; $("f-bow").textContent = BOW_KO[bow()]; $("say").textContent = words(); $("say").setAttribute("aria-live", playing ? "off" : "polite");      // 재생 중에는 음마다 읽지 않는다
    for (const id in show) $(id).hidden = !show[id]; for (const b of $("s-steps").children) b.setAttribute("aria-pressed", +b.dataset.step === step);
    $("s-line").textContent = step === SPOT ? "" : `${line() + 1}/${last + 1}줄`; $("s-prev").hidden = $("s-next").hidden = step === SPOT; $("s-prev").disabled = line() === 0; $("s-next").disabled = line() === last;
    $("s-go").textContent = playing ? (run.on ? "멈춤" : "준비 중") : [ "듣기", fresh ? "켜기" : "다음 음", "되풀이", "시작"][step]; $("s-go").disabled = step === SPOT && !spots.length;
    $("s-speed").textContent = `${speed[step] * 100}%`; $("s-speed").setAttribute("aria-label", `빠르기 ${speed[step] * 100}퍼센트`); $("s-loop").setAttribute("aria-pressed", loop); $("s-count").setAttribute("aria-pressed", count);
    $("s-info").textContent = `${song.keyName} · ${song.beats}박자 · 원곡: ${song.origin}`; strip();
  }

  // ---- 누르기
  const again = () => { if (run) start(true); else app.paint(); };
  function press() { if (run) stop(); else if (step === ONE) one(fresh ? i : i + 1); else start(); }
  function click(b) {
    const d = b.dataset;
    if (d.step) { stop(); step = +d.step; at(i); save(); }
    else if (d.spot) { const on = !!run; stop(); spot = +d.spot; if (on) start(); else at(i); }
    else if (b.id === "s-go") press(); else if (b.id === "s-back") one(i - 1); else if (b.id === "s-again") one(i);
    else if (b.id === "s-prev" || b.id === "s-next") { const l = line() + (b.id === "s-next" ? 1 : -1); stop(); at(song.read.lines[l][0]); }
    else if (b.id === "s-speed") { speed[step] = SPEEDS[(SPEEDS.indexOf(speed[step]) + 1) % SPEEDS.length]; again(); }
    else if (b.id === "s-loop") { loop = !loop; again(); } else if (b.id === "s-count") { count = !count; app.paint(); }
  }
  /** 단축키. 처리했으면 true. 단추에 초점이 있을 때의 Space는 그 단추를 누르는 일로 둔다 */
  function key(e) {
    if (e.ctrlKey || e.altKey || e.shiftKey) return false;
    if (e.code === "Escape" && run) stop(); else if (e.code === "Space" && !e.target.closest?.("button")) { if (!e.repeat) press(); }
    else if (e.code === "ArrowRight" && step !== SPOT) one(i + 1); else if (e.code === "ArrowLeft" && step !== SPOT) one(i - 1); else return false;
    e.preventDefault(); return true;
  }
  return {
    open() { let v = {}; try { v = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch {} step = [0, 1, 2, 3].includes(v.step) ? v.step : LISTEN; drawn = ""; choose(v.song); },
    close() { stop(); over = ""; voice.level(1); $("say").setAttribute("aria-live", "polite"); },
    stop, tick, paint, click, key, get playing() { return !!run; }, get names() { return notesOf(song.read).map((n) => n.name); }, get look() { return { id: song.id, step, i, k: run?.k ?? -1, pass: run?.pass ?? 0, on: !!run?.on }; },
  };
}
