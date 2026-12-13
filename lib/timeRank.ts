// =============================================================
// 시간 기록 랭킹 공통 (짧을수록 위): 카드 짝 맞추기 · 사천성 · 틀린그림 찾기 · 지뢰찾기
// - 한 판마다 한 줄 저장, 랭킹은 1인 최고(최단) 기록
// - period=week 는 이번 주 월요일 0시부터
// =============================================================

import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";

export type TimeTable = "memory_records" | "sichuan_records" | "spot_records" | "minesweeper_records";
export type TimeRankRow = { userId: number; nickname: string; timeMs: number; createdAt: string };

const RANK_LIMIT = 20;
const weekStartSql = "DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)";
const TABLES: readonly TimeTable[] = ["memory_records", "sichuan_records", "spot_records", "minesweeper_records"];

export async function loadTimeRanking(table: TimeTable, period: "week" | "all"): Promise<TimeRankRow[]> {
  if (!TABLES.includes(table)) throw new Error("unknown table");
  const inner = period === "week" ? `WHERE created_at >= ${weekStartSql}` : "";
  const outer = period === "week" ? `WHERE r.created_at >= ${weekStartSql}` : "";
  const [rows] = await getPool().query(
    `SELECT r.user_id, r.nickname, r.time_ms, r.created_at
     FROM ${table} r
     JOIN (SELECT user_id, MIN(time_ms) AS best FROM ${table} ${inner} GROUP BY user_id) b
       ON b.user_id = r.user_id AND b.best = r.time_ms
     ${outer}
     ORDER BY r.time_ms ASC, r.created_at ASC`
  ) as [any[], unknown];
  const seen = new Set<number>();
  const result: TimeRankRow[] = [];
  for (const r of rows) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    result.push({ userId: r.user_id, nickname: r.nickname, timeMs: r.time_ms, createdAt: r.created_at });
  }
  return result;
}

/** GET 랭킹 응답: 상위 20명 + 내 순위 */
export async function timeRankingResponse(req: NextRequest, table: TimeTable, tag: string) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const period = req.nextUrl.searchParams.get("period") === "all" ? "all" : "week";
  try {
    await ensureSchema();
    const all = await loadTimeRanking(table, period);
    const myIndex = all.findIndex(r => r.userId === auth.session.userId);
    return NextResponse.json({
      period,
      ranking: all.slice(0, RANK_LIMIT),
      me: myIndex >= 0 ? { ...all[myIndex], rank: myIndex + 1 } : null,
      total: all.length,
    });
  } catch (err) {
    console.error(`[minigame/${tag}]`, err);
    return NextResponse.json({ error: "랭킹을 불러오지 못했어요." }, { status: 500 });
  }
}

/** 기록 저장 후 내 최고 기록 · 이번 주 순위 */
export async function saveTimeRecord(
  table: TimeTable, userId: number, nickname: string, timeMs: number, extra: Record<string, number>,
) {
  if (!TABLES.includes(table)) throw new Error("unknown table");
  await ensureSchema();
  const pool = getPool();
  const [prevRows] = await pool.query(`SELECT MIN(time_ms) AS best FROM ${table} WHERE user_id = ?`, [userId]) as [any[], unknown];
  const prevBest: number | null = prevRows[0]?.best ?? null;
  const cols = Object.keys(extra);
  await pool.query(
    `INSERT INTO ${table} (user_id, nickname, time_ms${cols.map(c => `, ${c}`).join("")}) VALUES (?, ?, ?${cols.map(() => ", ?").join("")})`,
    [userId, nickname, timeMs, ...cols.map(c => extra[c])]
  );
  const week = await loadTimeRanking(table, "week");
  const weekRank = week.findIndex(r => r.userId === userId) + 1;
  return {
    timeMs,
    best: prevBest === null ? timeMs : Math.min(prevBest, timeMs),
    isNewBest: prevBest === null || timeMs < prevBest,
    weekRank: weekRank || null,
  };
}
