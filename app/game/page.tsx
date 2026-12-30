import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "../_components/SiteHeader";
import { getCurrentUser } from "../auth/session";
import { ThemeRunnerGame } from "./ThemeRunnerGame";
import { ThemeSortGame } from "./ThemeSortGame";
import { getThemeGameData } from "./theme-game";
import styles from "./page.module.scss";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "테마 게임"
};

export default async function ThemeGamePage({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const [{ mode }, data, user] = await Promise.all([searchParams, getThemeGameData(), getCurrentUser()]);
  const runner = mode === "runner";
  const userLabel = user ? user.provider === "mock" ? `${user.name} · 개발 로그인` : user.name : undefined;

  return (
    <main className={styles.page}>
      <SiteHeader active="game" userLabel={userLabel} />
      <nav aria-label="게임 고르기" className={styles.modes}>
        <Link aria-current={runner ? undefined : "page"} href="/game">테마 리듬</Link>
        <Link aria-current={runner ? "page" : undefined} href="/game?mode=runner">테마 러너</Link>
      </nav>
      {runner ? <ThemeRunnerGame data={data} /> : <ThemeSortGame data={data} />}
    </main>
  );
}
