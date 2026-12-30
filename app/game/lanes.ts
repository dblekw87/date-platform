import type { ThemeGameTheme } from "./theme-game";

export const laneCount = 4;
export const laneKeys = [["1", "d"], ["2", "f"], ["3", "j"], ["4", "k"]];

export function sharesFamily(left: ThemeGameTheme, right: ThemeGameTheme) {
  return left.family.some((word) => right.family.includes(word));
}

export function formatRate(value: number) {
  const text = value.toFixed(1);

  // Neither "-0.0%" nor "+0.0%": a move that rounds away has no sign.
  if (Number(text) === 0) return "0.0%";

  return `${value > 0 ? "+" : ""}${text}%`;
}

export function formatSession(date: string | null) {
  if (!date) return "";

  const [, month, day] = date.split("-");

  return `${Number(month)}월 ${Number(day)}일 장`;
}
