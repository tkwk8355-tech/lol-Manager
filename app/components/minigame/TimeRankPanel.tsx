"use client";

// =============================================================
// 시간 기록 랭킹 패널 (짧을수록 위) — 카드 짝 맞추기 · 사천성 공통
// 다른 미니게임과 같은 모양(AimGame.module.css)을 쓴다.
// refreshKey가 바뀌면 다시 불러온다 (기록을 낸 직후).
// =============================================================

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../AuthProvider";
import ProfileName from "../ProfileName";
import ui from "./AimGame.module.css";
import { WeeklyRewardFooter, useRankPreview } from "./RankPreview";
import rp from "./RankPreview.module.css";
import type { WeeklyGame } from "@/lib/weeklyRewardShared";

type RankRow = { userId: number; nickname: string; timeMs: number };
type RankRes = { ranking: RankRow[]; me: (RankRow & { rank: number }) | null; total: number };

export const fmtRecord = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(2);
  return m > 0 ? `${m}:${s.padStart(5, "0")}` : `${s}초`;
};

export default function TimeRankPanel({ api, refreshKey }: { api: string; refreshKey: number }) {
  const { user } = useAuth();
  const [period] = useState<"week" | "all">("week"); // 기록 게임은 이번 주 순위만 (월요일 0시 초기화)
  const [rank, setRank] = useState<RankRes | null>(null);
  const { shown: shownRank, more: rankMore } = useRankPreview(rank?.ranking ?? [], period);

  const load = useCallback(async (p: "week" | "all") => {
    const res = await fetch(`${api}?period=${p}`).catch(() => null);
    if (res?.ok) setRank(await res.json());
  }, [api]);
  useEffect(() => { load(period); }, [period, load, refreshKey]);

  return (
    <aside className={`ui-card ${ui.rank}`}>
      <div className={ui.rankHead}>
        <b>🏆 클랜 랭킹</b>
        <span className={rp.weekTag}>이번 주</span>
      </div>
      {!rank ? (
        <p className={ui.empty}>불러오는 중…</p>
      ) : rank.ranking.length === 0 ? (
        <p className={ui.empty}>{period === "week" ? "이번 주 기록이 아직 없어요. 1등을 차지해 보세요!" : "아직 기록이 없어요."}</p>
      ) : (
        <>
          <ol className={ui.rankList}>
            {shownRank.map((r, i) => (
              <li key={r.userId} className={r.userId === user?.userId ? ui.mine : ""}>
                <span className={ui.pos}>{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span>
                <span className={ui.name}><ProfileName userId={r.userId} nickname={r.nickname} /></span>
                <span className={ui.pts}>{fmtRecord(r.timeMs)}</span>
              </li>
            ))}
          </ol>
          {rankMore}
        </>
      )}
      {rank?.me && !shownRank.some(r => r.userId === rank.me!.userId) && (
        <div className={ui.myRow}>
          <span className={ui.pos}>{rank.me.rank}</span>
          <span className={ui.name}><ProfileName userId={rank.me.userId} nickname={rank.me.nickname} suffix=" (나)" /></span>
          <span className={ui.pts}>{fmtRecord(rank.me.timeMs)}</span>
        </div>
      )}
      {rank && rank.total > 0 && <p className={ui.rankFoot}>참가 {rank.total}명 · 1인 최고 기록 기준</p>}
      <WeeklyRewardFooter game={api.split("/").pop() as WeeklyGame} />
    </aside>
  );
}
