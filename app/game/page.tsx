import type { Metadata } from "next";
import { SiteHeader } from "../_components/SiteHeader";
import { getCurrentUser } from "../auth/session";
import { ThemeSortGame } from "./ThemeSortGame";
import { getThemeGameData } from "./theme-game";
import styles from "./page.module.scss";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "테마 맞추기"
};

export default async function ThemeGamePage() {
  const [data, user] = await Promise.all([getThemeGameData(), getCurrentUser()]);
  const userLabel = user ? user.provider === "mock" ? `${user.name} · 개발 로그인` : user.name : undefined;

  return (
    <main className={styles.page}>
      <SiteHeader active="game" userLabel={userLabel} />
      <ThemeSortGame data={data} />
    </main>
  );
}
