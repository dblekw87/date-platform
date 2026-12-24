"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { ThemeGameData, ThemeGameStock, ThemeGameTheme } from "./theme-game";
import styles from "./page.module.scss";

type Card = ThemeGameStock & { lane: number };

type Miss = {
  answer: string;
  card: Card;
  picked: string | null;
};

type Feedback = {
  card: Card;
  correct: boolean;
  id: number;
};

type Phase = "done" | "playing" | "ready";

const laneCount = 4;
const roundMs = 60_000;
const missPenaltyMs = 3_000;
const laneKeys = [["1", "d"], ["2", "f"], ["3", "j"], ["4", "k"]];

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

function formatRate(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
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

export function ThemeSortGame({ data }: { data: ThemeGameData }) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [lanes, setLanes] = useState<ThemeGameTheme[]>([]);
  const [deck, setDeck] = useState<Card[]>([]);
  const [position, setPosition] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState<Miss[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [remainingMs, setRemainingMs] = useState(roundMs);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const endsAt = useRef(0);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const playable = data.themes.length >= laneCount;
  const current = phase === "playing" ? deck[position] : undefined;
  const answered = hits + misses.length;

  const beep = useCallback((correct: boolean) => {
    const context = audio.current;

    if (!context) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;

    oscillator.type = correct ? "triangle" : "sawtooth";
    oscillator.frequency.setValueAtTime(correct ? 660 : 180, now);
    oscillator.frequency.exponentialRampToValueAtTime(correct ? 990 : 110, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.2);
  }, []);

  const start = () => {
    const picked = pickLanes(data.themes);
    const cards = picked.flatMap((theme, lane) => theme.stocks.map((stock) => ({ ...stock, lane })));

    if (!audio.current && typeof window !== "undefined" && "AudioContext" in window) {
      audio.current = new AudioContext();
    }

    endsAt.current = Date.now() + roundMs;
    setLanes(picked);
    setDeck(shuffle(cards));
    setPosition(0);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setHits(0);
    setMisses([]);
    setFeedback(null);
    setRemainingMs(roundMs);
    setPhase("playing");
  };

  const answer = useCallback((lane: number) => {
    if (phase !== "playing" || !current) return;

    const correct = current.lane === lane;

    beep(correct);
    setFeedback({ card: current, correct, id: position });

    if (correct) {
      const nextCombo = combo + 1;

      // Every five in a row adds half a step to what each card is worth.
      setScore((value) => value + Math.round(100 * (1 + Math.floor(nextCombo / 5) * 0.5)));
      setCombo(nextCombo);
      setMaxCombo((value) => Math.max(value, nextCombo));
      setHits((value) => value + 1);
    } else {
      endsAt.current -= missPenaltyMs;
      setCombo(0);
      setMisses((list) => [...list, { answer: lanes[current.lane].name, card: current, picked: lanes[lane].name }]);
    }

    setPosition(position + 1);

    if (position + 1 >= deck.length) setPhase("done");
  }, [beep, combo, current, deck.length, lanes, phase, position]);

  useEffect(() => {
    if (phase !== "playing") return;

    const timer = window.setInterval(() => {
      const left = Math.max(0, endsAt.current - Date.now());

      setRemainingMs(left);

      if (left === 0) setPhase("done");
    }, 100);

    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== "playing") return;

    const onKey = (event: KeyboardEvent) => {
      const lane = laneKeys.findIndex((keys) => keys.includes(event.key.toLowerCase()));

      if (lane >= 0) answer(lane);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [answer, phase]);

  // Cards still in the deck when time runs out go to the review too: a name
  // the player never reached is still one they have not learned.
  const unseen = phase === "done" ? deck.slice(position) : [];

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { x: event.clientX, y: event.clientY };
    setDrag({ x: 0, y: 0 });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;

    setDrag({ x: event.clientX - dragStart.current.x, y: event.clientY - dragStart.current.y });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStart.current = null;
    setDrag(null);

    const target = document
      .elementsFromPoint(event.clientX, event.clientY)
      .find((element) => element instanceof HTMLElement && element.dataset.lane !== undefined);

    if (target instanceof HTMLElement) answer(Number(target.dataset.lane));
  };

  if (!playable) {
    return (
      <section className={styles.empty}>
        <h1>테마 맞추기</h1>
        <p>오늘 게임판이 아직 없습니다. 게임판은 매일 저녁 8시, NXT 마감 뒤 그날 장에서 같이 움직인 테마로 만들어집니다.</p>
      </section>
    );
  }

  if (phase === "ready") {
    return (
      <section className={styles.intro}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)} · 저녁 8시 확정</span>
        <h1>종목 카드를 오늘의 테마 칸에 넣으세요</h1>
        <p>
          정답은 사전이 아니라 <strong>그날 같이 움직인 테마</strong>입니다. 반도체 회사도 로봇과 같이 오른 날이면 로봇 칸이 정답입니다.
        </p>
        <ul className={styles.rules}>
          <li>카드를 칸으로 끌거나, 칸을 누르거나, 키보드 1·2·3·4 (D·F·J·K)</li>
          <li>60초. 틀리면 3초 깎이고 콤보가 끊깁니다</li>
          <li>5콤보마다 카드 점수가 올라갑니다</li>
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

  if (phase === "done") {
    const reviewed = [...misses, ...unseen.map((card) => ({ answer: lanes[card.lane].name, card, picked: null }))];
    const accuracy = answered ? Math.round((hits / answered) * 100) : 0;

    return (
      <section className={styles.result}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)}</span>
        <h1>{score.toLocaleString()}점</h1>
        <div className={styles.stats}>
          <div><span>맞춘 카드</span><strong>{hits}</strong></div>
          <div><span>최대 콤보</span><strong>{maxCombo}</strong></div>
          <div><span>정확도</span><strong>{accuracy}%</strong></div>
        </div>

        <h2>오답 노트</h2>
        {reviewed.length ? (
          <ul className={styles.review}>
            {reviewed.map((miss) => (
              <li key={`${miss.card.symbol}-${miss.picked ?? "unseen"}`}>
                <strong>{miss.card.name}</strong>
                <em className={rateClass(miss.card.changeRate)}>{formatRate(miss.card.changeRate)}</em>
                <span>→ {miss.answer}</span>
                <small>{miss.picked ? `고른 칸: ${miss.picked}` : "못 본 카드"}</small>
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

  return (
    <section className={styles.board}>
      <div className={styles.hud}>
        <span>{formatSession(data.sessionDate)}</span>
        <strong>{score.toLocaleString()}점</strong>
        <span className={combo >= 5 ? styles.hotCombo : undefined}>{combo}콤보</span>
        <span>{position + 1} / {deck.length}</span>
      </div>
      <div className={styles.timer}>
        <span style={{ width: `${(remainingMs / roundMs) * 100}%` }} />
      </div>

      <div className={styles.stage}>
        {feedback ? (
          <p className={feedback.correct ? styles.hit : styles.miss} key={feedback.id}>
            {feedback.correct ? "정답" : "오답"} · {feedback.card.name}{" "}
            <em className={rateClass(feedback.card.changeRate)}>{formatRate(feedback.card.changeRate)}</em>
            {" → "}{lanes[feedback.card.lane].name}
          </p>
        ) : <p className={styles.hint}>카드를 알맞은 테마 칸으로</p>}

        {current ? (
          <div
            className={styles.card}
            key={current.symbol}
            onPointerCancel={() => { dragStart.current = null; setDrag(null); }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            style={drag ? { transform: `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 30}deg)` } : undefined}
          >
            {current.name}
          </div>
        ) : null}
      </div>

      <div className={styles.lanes}>
        {lanes.map((theme, lane) => (
          <button className={styles.lane} data-lane={lane} key={theme.name} onClick={() => answer(lane)} type="button">
            <kbd>{lane + 1}</kbd>
            <span>{theme.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
