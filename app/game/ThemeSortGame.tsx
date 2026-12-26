"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ThemeGameData, ThemeGameStock, ThemeGameTheme } from "./theme-game";
import styles from "./page.module.scss";

type Grade = "good" | "miss" | "perfect";

type Note = ThemeGameStock & {
  answer: number;
  grade: Grade | null;
  hitAt: number;
  id: number;
  picked: number | null;
};

type Judge = {
  grade: Grade;
  id: number;
  note: Note;
};

type Round = {
  combo: number;
  counts: Record<Grade, number>;
  feverUntil: number;
  hp: number;
  judge: Judge | null;
  maxCombo: number;
  nextHalfBeat: number;
  notes: Note[];
  pressedAt: number[];
  score: number;
  startedAt: number;
};

type View = Omit<Round, "nextHalfBeat" | "startedAt"> & { elapsed: number };

type Phase = "done" | "playing" | "ready";

const laneCount = 4;
const laneKeys = [["1", "d"], ["2", "f"], ["3", "j"], ["4", "k"]];
const beatMs = 500;
const travelMs = 5000;
// Longer than the fall, so the first note starts at the top of the track.
const leadInMs = 6000;
const perfectMs = 90;
const goodMs = 200;
const feverCombo = 10;
const feverMs = 8000;
const maxHp = 100;
// Where the judgment line sits, as a share of the track's height.
const hitLine = 0.84;
// Notes fall down the middle, then split off to their theme's column. Until
// the split only the name says where a note belongs; by the end of it the
// player still has over a second to reach the key.
const splitStart = 0.5;
const splitEnd = 0.75;
const centerLeft = 39;

const gradeLabels: Record<Grade, string> = {
  good: "GOOD",
  miss: "MISS",
  perfect: "PERFECT"
};

function shuffle<T>(items: T[]) {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));

    [copy[index], copy[other]] = [copy[other], copy[index]];
  }

  return copy;
}

function sharesFamily(left: ThemeGameTheme, right: ThemeGameTheme) {
  return left.family.some((word) => right.family.includes(word));
}

/*
 * Up to two of the day's leading themes always play, so every round is about
 * today; the rest are drawn at random. Themes whose names share a word never
 * play together — 자동차·전장 beside 자동차부품 is a coin toss, not a lesson.
 */
function pickLanes(themes: ThemeGameTheme[]) {
  const picked: ThemeGameTheme[] = [];
  const fits = (theme: ThemeGameTheme) => !picked.some((other) => sharesFamily(other, theme));

  for (const theme of themes.filter((item) => item.leading)) {
    if (picked.length < 2 && fits(theme)) picked.push(theme);
  }

  for (const theme of shuffle(themes.filter((item) => !picked.includes(item)))) {
    if (picked.length < laneCount && fits(theme)) picked.push(theme);
  }

  return shuffle(picked);
}

/*
 * Every note lands on the beat: three beats apart for the first twenty, while
 * the player learns the lanes, then two. Reading a stock name
 * takes longer than reading an arrow, so the chart never goes faster than that.
 */
function chart(lanes: ThemeGameTheme[]) {
  const stocks = shuffle(lanes.flatMap((theme, answer) => theme.stocks.map((stock) => ({ ...stock, answer }))));
  let hitAt = leadInMs;

  return stocks.map((stock, id) => {
    const note: Note = { ...stock, grade: null, hitAt, id, picked: null };

    hitAt += id < 20 ? beatMs * 3 : beatMs * 2;

    return note;
  });
}

// The round lives in a ref so the frame loop can mutate it; each frame hands
// the render a copy, which is what React may read.
function snapshot(state: Round, elapsed: number): View {
  return {
    combo: state.combo,
    counts: { ...state.counts },
    elapsed,
    feverUntil: state.feverUntil,
    hp: state.hp,
    judge: state.judge,
    maxCombo: state.maxCombo,
    notes: state.notes.map((note) => ({ ...note })),
    pressedAt: [...state.pressedAt],
    score: state.score
  };
}

function noteLeft(answer: number, progress: number) {
  const share = Math.min(1, Math.max(0, (progress - splitStart) / (splitEnd - splitStart)));
  const eased = share * share * (3 - 2 * share);

  return centerLeft + (answer * 25 + 1.5 - centerLeft) * eased;
}

function formatRate(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

function noteClass(value: number) {
  if (value > 0) return styles.noteUp;
  if (value < 0) return styles.noteDown;

  return styles.noteFlat;
}

function rateClass(value: number) {
  if (value > 0) return styles.up;
  if (value < 0) return styles.down;

  return styles.flat;
}

function formatSession(date: string | null) {
  if (!date) return "";

  const [, month, day] = date.split("-");

  return `${Number(month)}월 ${Number(day)}일 장`;
}

function rank(accuracy: number, survived: boolean) {
  if (!survived) return "F";
  if (accuracy >= 95) return "S";
  if (accuracy >= 85) return "A";
  if (accuracy >= 70) return "B";

  return "C";
}

function playKick(context: AudioContext, at: number, accent: boolean) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(accent ? 170 : 140, at);
  oscillator.frequency.exponentialRampToValueAtTime(45, at + 0.14);
  gain.gain.setValueAtTime(accent ? 0.5 : 0.35, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + 0.22);
}

function playHat(context: AudioContext, at: number, loud: boolean) {
  const length = Math.floor(context.sampleRate * 0.05);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);

  for (let index = 0; index < length; index += 1) samples[index] = Math.random() * 2 - 1;

  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();

  source.buffer = buffer;
  filter.type = "highpass";
  filter.frequency.value = 7000;
  gain.gain.setValueAtTime(loud ? 0.16 : 0.07, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(at);
}

function playJudge(context: AudioContext, grade: Grade) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  const pitch = grade === "perfect" ? 880 : grade === "good" ? 660 : 160;

  oscillator.type = grade === "miss" ? "sawtooth" : "triangle";
  oscillator.frequency.setValueAtTime(pitch, now);
  oscillator.frequency.exponentialRampToValueAtTime(grade === "miss" ? 90 : pitch * 1.5, now + 0.1);
  gain.gain.setValueAtTime(0.12, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.18);
}

export function ThemeSortGame({ data }: { data: ThemeGameData }) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [lanes, setLanes] = useState<ThemeGameTheme[]>([]);
  const [view, setView] = useState<View | null>(null);
  const round = useRef<Round | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const audioStart = useRef(0);
  const playable = data.themes.length >= laneCount;

  const start = () => {
    const picked = pickLanes(data.themes);

    if (!audio.current && typeof window !== "undefined" && "AudioContext" in window) {
      audio.current = new AudioContext();
    }

    void audio.current?.resume();
    // The audio clock and the frame clock start together, 50ms out, so the
    // first kick and the first note frame line up.
    audioStart.current = (audio.current?.currentTime ?? 0) + 0.05;
    const next: Round = {
      combo: 0,
      counts: { good: 0, miss: 0, perfect: 0 },
      feverUntil: 0,
      hp: maxHp,
      judge: null,
      maxCombo: 0,
      nextHalfBeat: 0,
      notes: chart(picked),
      pressedAt: Array.from({ length: laneCount }, () => -1000),
      score: 0,
      startedAt: performance.now() + 50
    };

    round.current = next;
    setLanes(picked);
    setView(snapshot(next, 0));
    setPhase("playing");
  };

  const settle = useCallback((note: Note, grade: Grade, picked: number | null, at: number) => {
    const state = round.current;

    if (!state) return;

    note.grade = grade;
    note.picked = picked;
    state.counts[grade] += 1;
    state.judge = { grade, id: note.id, note };

    if (grade === "miss") {
      state.combo = 0;
      state.hp = Math.max(0, state.hp - (picked === null ? 5 : 7));
    } else {
      const fever = at < state.feverUntil;

      state.combo += 1;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.hp = Math.min(maxHp, state.hp + (grade === "perfect" ? 3 : 1));
      state.score += Math.round((grade === "perfect" ? 300 : 150) * (fever ? 2 : 1) * (1 + Math.min(state.combo, 50) / 100));

      // Like a VI on a runaway stock: ten in a row trips it, and for a while
      // every hit is worth double.
      if (state.combo % feverCombo === 0) state.feverUntil = at + feverMs;
    }

    if (audio.current) playJudge(audio.current, grade);
  }, []);

  const press = useCallback((lane: number) => {
    const state = round.current;

    if (phase !== "playing" || !state) return;

    const at = performance.now() - state.startedAt;
    let target: Note | null = null;

    state.pressedAt[lane] = at;

    for (const note of state.notes) {
      if (note.grade !== null || Math.abs(at - note.hitAt) > goodMs) continue;
      if (!target || Math.abs(at - note.hitAt) < Math.abs(at - target.hitAt)) target = note;
    }

    // A press with no note near the line is a free swing, not a miss.
    if (!target) return;

    if (target.answer !== lane) {
      settle(target, "miss", lane, at);
    } else {
      settle(target, Math.abs(at - target.hitAt) <= perfectMs ? "perfect" : "good", lane, at);
    }
  }, [phase, settle]);

  useEffect(() => {
    if (phase !== "playing") return;

    let frame = 0;

    const tick = () => {
      const state = round.current;
      const context = audio.current;

      if (!state) return;

      const at = performance.now() - state.startedAt;

      for (const note of state.notes) {
        if (note.grade === null && at - note.hitAt > goodMs) settle(note, "miss", null, at);
      }

      // Schedule the beat a little ahead on the audio clock so it never
      // stutters behind a slow frame: kicks on the beat, hats between.
      if (context) {
        const lastMs = (state.notes[state.notes.length - 1]?.hitAt ?? 0) + beatMs * 2;

        while (state.nextHalfBeat * (beatMs / 2) <= lastMs) {
          const halfBeatMs = state.nextHalfBeat * (beatMs / 2);
          const when = audioStart.current + halfBeatMs / 1000;

          if (when > context.currentTime + 0.12) break;

          const fever = halfBeatMs < state.feverUntil;

          if (state.nextHalfBeat % 2 === 0) {
            playKick(context, when, state.nextHalfBeat % 8 === 0);
            if (fever) playHat(context, when, true);
          } else {
            playHat(context, when, fever);
          }

          state.nextHalfBeat += 1;
        }
      }

      setView(snapshot(state, at));

      if (state.hp === 0 || state.notes.every((note) => note.grade !== null)) {
        setPhase("done");

        return;
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(frame);
  }, [phase, settle]);

  useEffect(() => {
    if (phase !== "playing") return;

    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;

      const lane = laneKeys.findIndex((keys) => keys.includes(event.key.toLowerCase()));

      if (lane >= 0) {
        event.preventDefault();
        press(lane);
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [phase, press]);

  if (!playable) {
    return (
      <section className={styles.empty}>
        <h1>테마 리듬</h1>
        <p>오늘 게임판이 아직 없습니다. 게임판은 매일 저녁 8시, NXT 마감 뒤 그날 장에서 같이 움직인 테마로 만들어집니다.</p>
      </section>
    );
  }

  if (phase === "ready") {
    return (
      <section className={styles.intro}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)} · 저녁 8시 확정</span>
        <h1>떨어지는 종목을 박자에 맞춰 오늘의 테마로</h1>
        <p>
          정답은 사전이 아니라 <strong>그날 같이 움직인 테마</strong>입니다. 반도체 회사도 로봇과 같이 오른 날이면 로봇 칸이 정답입니다.
        </p>
        <ul className={styles.rules}>
          <li>종목 노트가 판정선에 닿는 순간 그 종목의 테마 키 — D·F·J·K (1·2·3·4), 모바일은 칸을 탭</li>
          <li>종목은 가운데로 떨어지다가 중간부터 자기 테마 칸으로 갈라집니다 — 갈라지기 전에 먼저 떠올려 보세요</li>
          <li>PERFECT ±0.09초 · GOOD ±0.2초 · 다른 테마를 누르거나 놓치면 MISS</li>
          <li>노트 색은 그날 등락 — 빨강은 오른 종목, 파랑은 내린 종목. 내린 종목도 그 테마로 같이 움직였으니 같은 키</li>
          <li>10콤보마다 <strong>VI 발동</strong> — 8초 동안 점수 2배</li>
          <li>MISS가 쌓여 체력이 0이 되면 장 마감</li>
        </ul>
        <div className={styles.todayThemes}>
          {data.themes.slice(0, 8).map((theme) => (
            <span className={theme.leading ? styles.leadingChip : styles.chip} key={theme.name}>
              {theme.name} <em className={rateClass(theme.averageChange)}>{formatRate(theme.averageChange)}</em>
            </span>
          ))}
        </div>
        <button className={styles.primary} onClick={start} type="button">시작</button>
      </section>
    );
  }

  const state = view;

  if (!state) return null;

  if (phase === "done") {
    const total = state.notes.length;
    const judged = state.counts.perfect + state.counts.good + state.counts.miss;
    const accuracy = judged ? Math.round(((state.counts.perfect + state.counts.good * 0.7) / judged) * 100) : 0;
    const survived = state.hp > 0;
    const reviewed = state.notes.filter((note) => note.grade === "miss" || note.grade === null);

    return (
      <section className={styles.result}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)} · {survived ? "완주" : `체력 소진 (${judged}/${total})`}</span>
        <div className={styles.resultHead}>
          <span className={styles.rank}>{rank(accuracy, survived)}</span>
          <h1>{state.score.toLocaleString()}점</h1>
        </div>
        <div className={styles.stats}>
          <div><span>PERFECT</span><strong>{state.counts.perfect}</strong></div>
          <div><span>GOOD</span><strong>{state.counts.good}</strong></div>
          <div><span>MISS</span><strong>{state.counts.miss}</strong></div>
          <div><span>최대 콤보</span><strong>{state.maxCombo}</strong></div>
          <div><span>정확도</span><strong>{accuracy}%</strong></div>
        </div>

        <h2>오답 노트</h2>
        {reviewed.length ? (
          <ul className={styles.review}>
            {reviewed.map((note) => (
              <li key={note.id}>
                <strong>{note.name}</strong>
                <em className={rateClass(note.changeRate)}>{formatRate(note.changeRate)}</em>
                <span>→ {lanes[note.answer].name}</span>
                <small>{note.grade === null ? "못 본 노트" : note.picked === null ? "놓침" : `누른 칸: ${lanes[note.picked].name}`}</small>
              </li>
            ))}
          </ul>
        ) : <p className={styles.perfect}>전부 맞췄습니다.</p>}

        <h2>이번 판 테마 정리</h2>
        <div className={styles.summary}>
          {lanes.map((theme) => (
            <div key={theme.name}>
              <h3>{theme.name} <em className={rateClass(theme.averageChange)}>{formatRate(theme.averageChange)}</em></h3>
              <p>{theme.stocks.map((stock) => stock.name).join(" · ")}</p>
            </div>
          ))}
        </div>

        <button className={styles.primary} onClick={start} type="button">다른 조합으로 다시</button>
      </section>
    );
  }

  const elapsed = state.elapsed;
  const fever = elapsed < state.feverUntil;
  const judge = state.judge;
  const visible = state.notes.filter((note) => note.grade === null && elapsed >= note.hitAt - travelMs);
  const lit = (lane: number) => elapsed - state.pressedAt[lane] < 120;

  return (
    <section className={fever ? `${styles.board} ${styles.fever}` : styles.board}>
      <div className={styles.hud}>
        <span>{formatSession(data.sessionDate)}</span>
        <strong>{state.score.toLocaleString()}점</strong>
        <span className={state.combo >= 5 ? styles.hotCombo : undefined}>{state.combo}콤보</span>
        <span>{state.counts.perfect + state.counts.good + state.counts.miss} / {state.notes.length}</span>
      </div>
      <div className={styles.timer}>
        <span style={{ width: `${state.hp}%` }} />
      </div>

      <div className={styles.track}>
        {lanes.map((theme, lane) => (
          <div
            className={lit(lane) ? `${styles.column} ${styles.columnLit}` : styles.column}
            key={theme.name}
            onPointerDown={(event) => { event.preventDefault(); press(lane); }}
          />
        ))}

        <div className={styles.hitLine} style={{ top: `${hitLine * 100}%` }} />

        {visible.map((note) => {
          const progress = (elapsed - (note.hitAt - travelMs)) / travelMs;

          return (
            <div
              className={`${styles.note} ${noteClass(note.changeRate)}`}
              key={note.id}
              style={{
                left: `${noteLeft(note.answer, progress)}%`,
                top: `${progress * hitLine * 100}%`
              }}
            >
              <span>{note.name}</span>
              <em>{formatRate(note.changeRate)}</em>
            </div>
          );
        })}

        {fever ? <div className={styles.feverBanner}>VI 발동 · 점수 2배</div> : null}

        {judge && elapsed - judge.note.hitAt < 900 ? (
          <div className={`${styles.judge} ${styles[judge.grade]}`} key={judge.id}>
            <strong>{gradeLabels[judge.grade]}</strong>
            <span>
              {judge.note.name} <em className={rateClass(judge.note.changeRate)}>{formatRate(judge.note.changeRate)}</em> → {lanes[judge.note.answer].name}
            </span>
          </div>
        ) : null}
      </div>

      <div className={styles.lanes}>
        {lanes.map((theme, lane) => (
          <button
            className={lit(lane) ? `${styles.lane} ${styles.laneLit}` : styles.lane}
            key={theme.name}
            onPointerDown={(event) => { event.preventDefault(); press(lane); }}
            type="button"
          >
            <kbd>{laneKeys[lane][1].toUpperCase()}</kbd>
            <span>{theme.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
