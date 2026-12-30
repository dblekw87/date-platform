export type ThemeGameStock = {
  changeRate: number;
  name: string;
  symbol: string;
};

export type ThemeGameTheme = {
  averageChange: number;
  // The theme's average change at each step of the day; null when too few of
  // its stocks were sampled from the open. Boards published before the runner
  // have no field at all.
  course?: number[] | null;
  family: string[];
  leading: boolean;
  name: string;
  rank: number;
  stocks: ThemeGameStock[];
  turnover: number;
};

export type ThemeGameData = {
  course: { openMinute: number; stepMinutes: number } | null;
  sessionDate: string | null;
  themes: ThemeGameTheme[];
};

const backendUrl = process.env.DATE_BACKEND_URL ?? "http://localhost:4010";
// The deployed site cannot reach the collector, so it reads the board the
// collector publishes beside board.json (see kr/market-board/providers.ts).
const snapshotUrl = process.env.DATE_GAME_SNAPSHOT_URL
  ?? "https://cdn.jsdelivr.net/gh/dblekw87/date-board-snapshot@main/game.json";
const emptyGame: ThemeGameData = { course: null, sessionDate: null, themes: [] };

/*
 * The backend settles each day's board at 20:00, after NXT closes, from the
 * theme every stock moved with that day. This page only reads it; an empty
 * board renders the empty state rather than a stand-in deck.
 */
export async function getThemeGameData(): Promise<ThemeGameData> {
  const live = await readGame(new URL("/api/theme-game", backendUrl));

  if (live) return live;

  return await readGame(new URL(snapshotUrl)) ?? emptyGame;
}

async function readGame(url: URL): Promise<ThemeGameData | null> {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000)
    });

    if (!response.ok) return null;

    const data = await response.json() as ThemeGameData;

    return {
      course: data.course ?? null,
      sessionDate: data.sessionDate ?? null,
      themes: Array.isArray(data.themes) ? data.themes : []
    };
  } catch {
    return null;
  }
}
