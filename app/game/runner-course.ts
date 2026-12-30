import { laneCount, sharesFamily } from "./lanes";
import type { ThemeGameData, ThemeGameTheme } from "./theme-game";

// Changing lanes costs this many points of return, so chasing every flicker
// loses to staying put. At 0.1 the best road changed lanes 25 times a day; at
// 0.5 it changes 10 to 14 (five days in December 2026). It is a game rule, not
// a real trading cost.
export const switchCost = 0.5;

export type RunnerLane = {
  // Change in the theme's average over each step: what holding the lane pays.
  gains: number[];
  theme: ThemeGameTheme;
};

export type RunnerCourse = {
  lanes: RunnerLane[];
  openMinute: number;
  stepMinutes: number;
  steps: number;
};

export type Run = { from: number; gain: number; lane: number; to: number };

/*
 * The four themes that moved the most over the day, not the four largest: a
 * road that never changes colour asks nothing of the player. The pick has no
 * randomness, so everyone runs the same road that day.
 */
export function buildRunnerCourse(data: ThemeGameData): RunnerCourse | null {
  if (!data.course) return null;

  const candidates = data.themes
    .filter((theme) => (theme.course?.length ?? 0) > 1)
    .map((theme) => {
      const course = theme.course ?? [];
      const gains = course.slice(1).map((value, index) => value - course[index]);

      return { gains, theme, travel: gains.reduce((sum, gain) => sum + Math.abs(gain), 0) };
    })
    .sort((left, right) => right.travel - left.travel);
  const picked: typeof candidates = [];

  for (const candidate of candidates) {
    if (picked.length < laneCount && !picked.some((other) => sharesFamily(other.theme, candidate.theme))) {
      picked.push(candidate);
    }
  }

  if (picked.length < laneCount) return null;

  return {
    lanes: picked.map(({ gains, theme }) => ({ gains, theme })),
    openMinute: data.course.openMinute,
    stepMinutes: data.course.stepMinutes,
    steps: Math.min(...picked.map(({ gains }) => gains.length))
  };
}

/** The best lane at every step once lane changes are paid for. */
export function bestPath({ lanes, steps }: RunnerCourse) {
  let totals = lanes.map((lane) => lane.gains[0]);
  const cameFrom: number[][] = [];

  for (let step = 1; step < steps; step += 1) {
    const from = lanes.map((_, lane) => totals
      .map((total, other) => ({ other, total: total - (other === lane ? 0 : switchCost) }))
      .reduce((best, option) => option.total > best.total ? option : best));

    cameFrom.push(from.map((option) => option.other));
    totals = lanes.map((lane, index) => from[index].total + lane.gains[step]);
  }

  let lane = totals.indexOf(Math.max(...totals));
  const total = totals[lane];
  const path = [lane];

  for (const from of cameFrom.reverse()) {
    lane = from[lane];
    path.unshift(lane);
  }

  return { path, total };
}

/** Consecutive steps in one lane, with what the lane moved over them. */
export function toRuns(path: number[], lanes: RunnerLane[]) {
  const runs: Run[] = [];

  path.forEach((lane, step) => {
    const last = runs[runs.length - 1];
    const gain = lanes[lane].gains[step];

    if (last?.lane === lane) {
      last.gain += gain;
      last.to = step + 1;
    } else {
      runs.push({ from: step, gain, lane, to: step + 1 });
    }
  });

  return runs;
}

export function clockAt({ openMinute, stepMinutes }: RunnerCourse, step: number) {
  const minute = openMinute + step * stepMinutes;

  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
