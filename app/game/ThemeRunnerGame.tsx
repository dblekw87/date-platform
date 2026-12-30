"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatRate, formatSession, laneCount, laneKeys } from "./lanes";
import { bestPath, buildRunnerCourse, clockAt, switchCost, toRuns } from "./runner-course";
import { drawRunner } from "./runner-draw";
import type { ThemeGameData } from "./theme-game";
import styles from "./page.module.scss";

type Round = {
  elapsed: number;
  // Milliseconds spent in each lane during each step.
  held: number[][];
  lane: number;
  // The lane the player last paid to be in, and since when they left it.
  paidLane: number;
  position: number;
  profit: number;
  switches: number;
  wanderedMs: number;
};

type View = Pick<Round, "elapsed" | "lane" | "profit" | "switches">;
type Phase = "done" | "playing" | "ready";

const runMs = 90_000;
const countdownMs = 3000;
// A move across two lanes, or one taken back at once, is one change.
const settleMs = 350;
const swipePixels = 28;

function rateClass(value: number) {
  if (value > 0.05) return styles.up;
  if (value < -0.05) return styles.down;

  return styles.flat;
}

function rank(share: number) {
  if (share >= 0.85) return "S";
  if (share >= 0.7) return "A";
  if (share >= 0.45) return "B";
  if (share > 0) return "C";

  return "F";
}

function viewOf({ elapsed, lane, profit, switches }: Round): View {
  return { elapsed, lane, profit, switches };
}

export function ThemeRunnerGame({ data }: { data: ThemeGameData }) {
  const course = useMemo(() => buildRunnerCourse(data), [data]);
  const best = useMemo(() => course ? bestPath(course) : null, [course]);
  const [path, setPath] = useState<number[]>([]);
  const [phase, setPhase] = useState<Phase>("ready");
  const [view, setView] = useState<View | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const round = useRef<Round | null>(null);
  const swipeFrom = useRef<number | null>(null);

  const start = () => {
    if (!course) return;

    const next: Round = {
      elapsed: -countdownMs,
      held: Array.from({ length: course.steps }, () => Array.from({ length: laneCount }, () => 0)),
      lane: 1,
      paidLane: 1,
      position: 1,
      profit: 0,
      switches: 0,
      wanderedMs: 0
    };

    round.current = next;
    setView(viewOf(next));
    setPhase("playing");
  };

  const moveTo = useCallback((lane: number) => {
    if (round.current) round.current.lane = Math.min(laneCount - 1, Math.max(0, lane));
  }, []);

  const moveBy = useCallback((by: number) => {
    if (round.current) moveTo(round.current.lane + by);
  }, [moveTo]);

  useEffect(() => {
    if (phase !== "playing" || !course) return;

    const stepMs = runMs / course.steps;
    let frame = 0;
    let last = performance.now();
    let shownAt = 0;

    const tick = (now: number) => {
      const state = round.current;

      if (!state) return;

      // Capped, so a tab left in the background pauses instead of leaping on.
      const passed = Math.min(50, Math.max(0, now - last));

      last = now;
      state.elapsed += passed;
      state.position += (state.lane - state.position) * Math.min(1, passed / 60);

      if (state.elapsed < 0) {
        // Picking a lane before the open is free.
        state.paidLane = state.lane;
      } else {
        const step = Math.min(course.steps - 1, Math.floor(state.elapsed / stepMs));

        state.held[step][state.lane] += passed;
        state.profit += course.lanes[state.lane].gains[step] * (passed / stepMs);
        state.wanderedMs = state.lane === state.paidLane ? 0 : state.wanderedMs + passed;

        if (state.wanderedMs >= settleMs) {
          state.paidLane = state.lane;
          state.profit -= switchCost;
          state.switches += 1;
          state.wanderedMs = 0;
        }
      }

      if (canvas.current) {
        drawRunner(canvas.current, {
          course,
          position: state.position,
          progress: state.elapsed / stepMs,
          stride: state.elapsed / 75
        });
      }

      if (state.elapsed >= runMs) {
        setPath(state.held.map((lanes) => lanes.indexOf(Math.max(...lanes))));
        setView(viewOf(state));
        setPhase("done");

        return;
      }

      if (now - shownAt > 80) {
        shownAt = now;
        setView(viewOf(state));
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(frame);
  }, [course, phase]);

  useEffect(() => {
    if (phase !== "playing") return;

    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;

      const lane = laneKeys.findIndex((keys) => keys.includes(event.key.toLowerCase()));

      if (event.key === "ArrowLeft") moveBy(-1);
      else if (event.key === "ArrowRight") moveBy(1);
      else if (lane >= 0) moveTo(lane);
      else return;

      event.preventDefault();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [moveBy, moveTo, phase]);

  if (!course || !best) {
    return (
      <section className={styles.empty}>
        <h1>테마 러너</h1>
        <p>오늘 달릴 코스가 아직 없습니다. 코스는 매일 저녁 8시, 그날 테마들이 시간대별로 움직인 기록으로 만들어집니다.</p>
      </section>
    );
  }

  if (phase === "ready") {
    return (
      <section className={styles.intro}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)} · 시험판</span>
        <h1>하루 장을 90초에 달리기</h1>
        <p>
          길 네 개는 그날 가장 크게 출렁인 테마이고, 길의 색은 <strong>그 시각 실제 움직임</strong>입니다. 돈이 옮겨 가는 길로 갈아타며 달려 보세요.
        </p>
        <ul className={styles.rules}>
          <li>빨간 길은 오르는 구간이라 수익이 쌓이고, 파란 길은 내리는 구간이라 깎입니다</li>
          <li>←→ 키나 D·F·J·K, 모바일은 좌우로 밀거나 아래 칸을 탭</li>
          <li>길을 바꿀 때마다 −{switchCost}% — 계속 탈지 갈아탈지 고르는 게임입니다</li>
          <li>출발 전 3초 동안은 공짜로 길을 고를 수 있습니다</li>
        </ul>
        <div className={styles.todayThemes}>
          {course.lanes.map(({ theme }) => <span className={styles.chip} key={theme.name}>{theme.name}</span>)}
        </div>
        <button className={styles.primary} onClick={start} type="button">달리기</button>
      </section>
    );
  }

  if (!view) return null;

  const stepMs = runMs / course.steps;

  if (phase === "done") {
    const share = best.total > 0 ? view.profit / best.total : 0;
    const roads = [
      { label: "내가 탄 길", path, total: view.profit },
      { label: "가장 좋았던 길", path: best.path, total: best.total }
    ];

    return (
      <section className={styles.result}>
        <span className={styles.kicker}>{formatSession(data.sessionDate)} · 완주</span>
        <div className={styles.resultHead}>
          <span className={styles.rank}>{rank(share)}</span>
          <h1>{formatRate(view.profit)}</h1>
        </div>
        <p>가장 좋았던 길은 {formatRate(best.total)}였고, 그중 {Math.max(0, Math.round(share * 100))}%를 탔습니다. 길은 {view.switches}번 바꿨습니다.</p>

        {roads.map((road) => (
          <div className={styles.road} key={road.label}>
            <h2>{road.label} <em className={rateClass(road.total)}>{formatRate(road.total)}</em></h2>
            <ol className={styles.roadRuns}>
              {toRuns(road.path, course.lanes).map((run) => (
                <li key={run.from}>
                  <span>{clockAt(course, run.from)}~{clockAt(course, run.to)}</span>
                  <strong>{course.lanes[run.lane].theme.name}</strong>
                  <em className={rateClass(run.gain)}>{formatRate(run.gain)}</em>
                </li>
              ))}
            </ol>
          </div>
        ))}

        <p className={styles.kicker}>테마 대표 종목들의 평균 등락으로 만든 게임 점수입니다. 지나간 하루를 다시 달린 것이라 실제 매매 성과와는 다릅니다.</p>
        <button className={styles.primary} onClick={start} type="button">다시 달리기</button>
      </section>
    );
  }

  const step = Math.min(course.steps - 1, Math.max(0, Math.floor(view.elapsed / stepMs)));

  return (
    <section className={styles.board}>
      <div className={styles.hud}>
        <span>{clockAt(course, step)}</span>
        <strong className={rateClass(view.profit)}>{formatRate(view.profit)}</strong>
        <span>바꾼 횟수 {view.switches}</span>
      </div>
      <div className={styles.timer}>
        <span style={{ width: `${Math.max(0, view.elapsed / runMs) * 100}%` }} />
      </div>
      <div
        className={styles.runnerTrack}
        onPointerCancel={() => { swipeFrom.current = null; }}
        onPointerDown={(event) => {
          swipeFrom.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (swipeFrom.current === null || Math.abs(event.clientX - swipeFrom.current) < swipePixels) return;

          moveBy(event.clientX > swipeFrom.current ? 1 : -1);
          swipeFrom.current = null;
        }}
        onPointerUp={() => { swipeFrom.current = null; }}
      >
        <canvas aria-label="테마 네 개의 길을 달리는 화면" ref={canvas} role="img" />
        {view.elapsed < 0 ? <div className={styles.countdown}>{Math.ceil(-view.elapsed / 1000)}</div> : null}
      </div>
      <div className={styles.lanes}>
        {course.lanes.map(({ theme }, lane) => (
          <button
            className={view.lane === lane ? `${styles.lane} ${styles.laneLit}` : styles.lane}
            key={theme.name}
            onPointerDown={(event) => { event.preventDefault(); moveTo(lane); }}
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
