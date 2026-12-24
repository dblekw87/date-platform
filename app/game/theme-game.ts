export type ThemeGameStock = {
  changeRate: number;
  name: string;
  symbol: string;
};

export type ThemeGameTheme = {
  averageChange: number;
  family: string[];
  leading: boolean;
  name: string;
  rank: number;
  stocks: ThemeGameStock[];
  turnover: number;
};

export type ThemeGameData = {
  sessionDate: string | null;
  themes: ThemeGameTheme[];
};

const backendUrl = process.env.DATE_BACKEND_URL ?? "http://localhost:4010";

/*
 * The backend settles each day's board at 20:00, after NXT closes, from the
 * theme every stock moved with that day. This page only reads it; an empty
 * board renders the empty state rather than a stand-in deck.
 */
export async function getThemeGameData(): Promise<ThemeGameData> {
  try {
    const response = await fetch(new URL("/api/theme-game", backendUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(5000)
    });

    if (!response.ok) return { sessionDate: null, themes: [] };

    const data = await response.json() as ThemeGameData;

    return {
      sessionDate: data.sessionDate ?? null,
      themes: Array.isArray(data.themes) ? data.themes : []
    };
  } catch {
    return { sessionDate: null, themes: [] };
  }
}
