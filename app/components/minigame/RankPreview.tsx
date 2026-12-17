"use client";

// =============================================================
// 순위 목록 접기: 처음엔 상위 RANK_PREVIEW명만 보여주고, '전체보기'를 누르면 나머지를 편다.
// 모든 랭킹 게임(에임 · 테트리스 · 사과 · 죽림고수 · 카드 · 사천성 · 틀린그림 · 오목 · 장기)이 같이 쓴다.
// resetKey가 바뀌면 다시 접는다. 기록 게임은 아래에 주간 보상 안내 + 지난주 수상자(WeeklyRewardFooter)를 붙인다.
// =============================================================

import { useEffect, useState } from "react";
import ProfileName from "../ProfileName";
import css from "./RankPreview.module.css";
import { WEEKLY_REWARD_TEXT, type WeeklyGame, type WeeklyWinner } from "@/lib/weeklyRewardShared";

export const RANK_PREVIEW = 5;

export function useRankPreview<T>(rows: readonly T[], resetKey: unknown) {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [resetKey]);
  const shown = open ? rows : rows.slice(0, RANK_PREVIEW);
  const more = rows.length > RANK_PREVIEW ? (
    <button type="button" className={css.more} onClick={() => setOpen(o => !o)} aria-expanded={open}>
      {open ? "접기" : `전체보기 (${rows.length}명)`}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
           className={open ? css.up : ""} aria-hidden><path d="m6 9 6 6 6-6" /></svg>
    </button>
  ) : null;
  return { shown, more };
}

// ------------------------------ 주간 보상 안내 + 지난주 수상자 ------------------------------

const MEDALS = ["🥇", "🥈", "🥉"];

/** 기록 게임 순위 패널 아래: '매주 월요일 0시 초기화 · 1등 50P …' + 지난주 1~3등 */
export function WeeklyRewardFooter({ game }: { game: WeeklyGame }) {
  const [last, setLast] = useState<{ weekStart: string | null; winners: WeeklyWinner[] } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/minigame/weekly-rewards?game=${game}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive && j) setLast(j); })
      .catch(() => {});
    return () => { alive = false; };
  }, [game]);

  return (
    <div className={css.reward}>
      <p className={css.rewardRule}>🎁 {WEEKLY_REWARD_TEXT}</p>
      {last && last.winners.length > 0 && (
        <div className={css.lastWeek}>
          <span className={css.lastLabel}>지난주 ({last.weekStart?.slice(5).replace("-", "/")}~)</span>
          {last.winners.map(w => (
            <span key={w.place} className={css.winner}>
              {MEDALS[w.place - 1]} <ProfileName userId={w.userId} nickname={w.nickname} size={18} />
              {w.points > 0 && <em>+{w.points}P</em>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
