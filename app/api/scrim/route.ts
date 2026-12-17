import { NextRequest, NextResponse } from "next/server";
import { requireAuth, isAdminRole } from "@/lib/auth";
import { getPool, ensureSchema } from "@/lib/db";
import { tierBaseScore, winRateAdjust, mmrToScrimTier, SCRIM_TIER_KO } from "@/lib/scrim";

export const dynamic = "force-dynamic";

const TIER_ORDER = ["IRON","BRONZE","SILVER","GOLD","PLATINUM","EMERALD","DIAMOND","MASTER","GRANDMASTER","CHALLENGER"];
const RANK_ORDER: Record<string,number> = { IV:0, III:1, II:2, I:3 };

function tierScore(tier: string|null, rank: string|null, lp: number) {
  if (!tier) return -1;
  return TIER_ORDER.indexOf(tier) * 400 + (RANK_ORDER[rank ?? "IV"] ?? 0) * 100 + (lp ?? 0);
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { allowScrimOnly: true });
  if (!auth.ok) return auth.response;
  try {
    await ensureSchema();
    const pool = getPool();

    // scrim_only 계정(내전관람 등)은 통계에서 제외
    const [members] = await pool.query(
      `SELECT m.id, m.nickname FROM members m
       WHERE (m.main_line != 'ARAM' OR m.main_line IS NULL)
       AND m.status NOT IN ('withdraw', 'black')
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.member_id = m.id AND u.scrim_only = 1)
       ORDER BY m.nickname ASC`
    ) as [any[], any];

    const [accTiers] = await pool.query(
      `SELECT member_id, is_main, solo_tier, solo_rank, solo_lp FROM accounts ORDER BY is_main DESC, id ASC`
    ) as [any[], any];

    const tierByMember = new Map<number, { tier:string; rank:string; lp:number } | null>();
    const mainSeen = new Set<number>();
    for (const a of accTiers) {
      const cur = a.solo_tier ? { tier: a.solo_tier, rank: a.solo_rank||"I", lp: a.solo_lp||0 } : null;
      if (a.is_main && !mainSeen.has(a.member_id)) {
        mainSeen.add(a.member_id);
        tierByMember.set(a.member_id, cur);
        continue;
      }
      if (mainSeen.has(a.member_id)) continue;
      const prev = tierByMember.get(a.member_id) ?? null;
      tierByMember.set(a.member_id,
        tierScore(cur?.tier??null, cur?.rank??null, cur?.lp??0) > tierScore(prev?.tier??null, prev?.rank??null, prev?.lp??0) ? cur : prev
      );
    }

    const [ratingRows] = await pool.query(
      `SELECT member_id, mmr FROM scrim_ratings`
    ) as [any[], any];
    const ratingMap = new Map<number, number>(ratingRows.map((r: any) => [r.member_id, r.mmr]));

    const [parts] = await pool.query(
      `SELECT p.member_id, p.line, p.champion, p.kills, p.deaths, p.assists, p.is_mvp,
              p.damage, p.cs, m.game_duration,
              IF(m.winner_team > 0 AND p.team = m.winner_team, 1, 0) AS win
       FROM scrim_participants p
       JOIN scrim_matches m ON m.id = p.match_id WHERE m.status = 'done'`
    ) as [any[], any];

    // MVP 횟수: 경기별 MVP는 scrim_participants.is_mvp에 저장된다 (아래 parts 집계에서 함께 센다).
    // 예전엔 point_logs의 'scrim_mvp' 로그를 셌는데, 현재는 그 로그가 기록되지 않아 항상 0이 나왔다.
    const mvpCountByMember = new Map<number, number>();

    const LINES = ["TOP","JG","MID","ADC","SUP"];
    const emptyLineStats = () => Object.fromEntries(LINES.map((l) => [l, {games:0,wins:0,kills:0,deaths:0,assists:0}]));
    type ChampAgg = { games:number; wins:number; kills:number; deaths:number; assists:number };
    const emptyLineChamps = () => Object.fromEntries(LINES.map((l) => [l, new Map<string,number>()]));

    const statMap = new Map<number, {
      lineStats: Record<string,{games:number;wins:number;kills:number;deaths:number;assists:number}>;
      lineChamps: Record<string, Map<string,number>>;
      champs: Map<string, ChampAgg>; // 라인 구분 없이 챔피언별 누적 기록 (상세보기 챔피언 통계용)
      kills:number; deaths:number; assists:number; games:number; wins:number;
      // DPM / 분당 CS: 경기 시간이 기록된 경기(Riot 자동 동기화)만 합산한다
      timedDamage:number; timedCs:number; timedSec:number; timedGames:number;
    }>();
    for (const p of parts) {
      if (!statMap.has(p.member_id)) statMap.set(p.member_id, {
        lineStats: emptyLineStats(), lineChamps: emptyLineChamps(), champs: new Map(),
        kills:0, deaths:0, assists:0, games:0, wins:0,
        timedDamage:0, timedCs:0, timedSec:0, timedGames:0,
      });
      const s = statMap.get(p.member_id)!;
      const line = (p.line ?? "").toUpperCase();
      if (LINES.includes(line)) {
        s.lineStats[line].games++;
        if (p.win === 1) s.lineStats[line].wins++;
        s.lineStats[line].kills += p.kills;
        s.lineStats[line].deaths += p.deaths;
        s.lineStats[line].assists += p.assists;
        if (p.champion) {
          const cm = s.lineChamps[line];
          cm.set(p.champion, (cm.get(p.champion) ?? 0) + 1);
        }
      }
      if (p.champion) {
        const c = s.champs.get(p.champion) ?? { games:0, wins:0, kills:0, deaths:0, assists:0 };
        c.games++; if (p.win === 1) c.wins++;
        c.kills += p.kills; c.deaths += p.deaths; c.assists += p.assists;
        s.champs.set(p.champion, c);
      }
      if (Number(p.is_mvp) === 1) mvpCountByMember.set(p.member_id, (mvpCountByMember.get(p.member_id) ?? 0) + 1);
      const dur = Number(p.game_duration) || 0;
      if (dur > 0) {
        s.timedDamage += Number(p.damage) || 0;
        s.timedCs += Number(p.cs) || 0;
        s.timedSec += dur;
        s.timedGames++;
      }
      s.kills += p.kills; s.deaths += p.deaths; s.assists += p.assists; s.games++;
      if (p.win === 1) s.wins++;
    }

    const players = members.map((m) => {
      const t = tierByMember.get(m.id) ?? null;
      const s = statMap.get(m.id) ?? {
        lineStats: emptyLineStats(), lineChamps: emptyLineChamps(), champs: new Map<string, ChampAgg>(),
        kills:0, deaths:0, assists:0, games:0, wins:0,
        timedDamage:0, timedCs:0, timedSec:0, timedGames:0,
      };
      const lineCounts = Object.fromEntries(LINES.map((l) => [l, s.lineStats[l].games]));
      const lineChamps = Object.fromEntries(LINES.map((l) => [
        l,
        [...s.lineChamps[l].entries()].sort((a,b) => b[1]-a[1]).slice(0,3).map(([id,count]) => ({id,count})),
      ]));
      // 챔피언별 통계: 판수 많은 순 상위 9개 (승률 / KDA 포함)
      const champStats = [...s.champs.entries()]
        .sort((a, b) => b[1].games - a[1].games || b[1].wins - a[1].wins)
        .slice(0, 9)
        .map(([id, c]) => ({
          id, games: c.games, wins: c.wins, kills: c.kills, deaths: c.deaths, assists: c.assists,
          winRate: Math.round((c.wins / c.games) * 100),
          kda: ((c.kills + c.assists) / Math.max(c.deaths, 1)).toFixed(2),
        }));
      const kda = s.games > 0 ? ((s.kills + s.assists) / Math.max(s.deaths, 1)).toFixed(2) : null;
      const winRate = s.games > 0 ? Math.round((s.wins / s.games) * 100) : null;
      const mvpCount = mvpCountByMember.get(m.id) ?? 0;
      const minutes = s.timedSec / 60;
      const dpm = minutes > 0 ? Math.round(s.timedDamage / minutes) : null;
      const cspm = minutes > 0 ? Number((s.timedCs / minutes).toFixed(1)) : null;
      const base = tierBaseScore(t?.tier, t?.lp);
      const adjust = winRateAdjust(s.wins, s.games);
      const scrimScore = base + adjust;
      return {
        memberId: m.id, nickname: m.nickname,
        tier: t?.tier ?? null, rank: t?.rank ?? null, lp: t?.lp ?? 0,
        lineCounts, lineStats: s.lineStats, lineChamps, champStats, kills: s.kills, deaths: s.deaths, assists: s.assists, games: s.games, wins: s.wins, kda, winRate,
        mvpCount, scrimScore, dpm, cspm, timedGames: s.timedGames,
        scrimMmr: ratingMap.has(m.id) ? ratingMap.get(m.id)! : null,
        scrimTier: ratingMap.has(m.id) ? SCRIM_TIER_KO[mmrToScrimTier(ratingMap.get(m.id)!)] : null,
      };
    });

    players.sort((a, b) => b.games - a.games || a.nickname.localeCompare(b.nickname));

    // MMR 순위 (1 = 가장 높음). 순위표 · 정렬은 이 값으로 해서, 점수 숫자 없이도 순서는 맞게 나온다.
    const rankOrder = players
      .filter((p) => p.scrimMmr !== null)
      .sort((a, b) => b.scrimMmr! - a.scrimMmr! || a.nickname.localeCompare(b.nickname, "ko"));
    const mmrRankMap = new Map(rankOrder.map((p, i) => [p.memberId, i + 1]));

    // 운영진이 아니면(내전 관람 · 일반 클랜원) 점수 숫자는 아예 보내지 않는다 (화면에서만 숨기면 개발자 도구로 보임)
    const isAdmin = !auth.session.scrimOnly && isAdminRole(auth.session.role);
    const result = players.map((p) => ({
      ...p,
      mmrRank: mmrRankMap.get(p.memberId) ?? null,
      ...(isAdmin ? {} : { scrimMmr: null, scrimScore: 0 }),
    }));
    return NextResponse.json({ players: result });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "내전 통계 조회 실패" }, { status: 500 });
  }
}
