import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { COUNTDOWN_MS, replay, ticksToMs } from "@/lib/bambooShared";

// =============================================================
// 미니게임: 죽림고수 — 기록 저장 + 랭킹 (오래 버틸수록 위)
// GET  /api/minigame/bamboo?period=week|all → 랭킹(1인 최고 기록) + 내 순위
// POST { action: "start" }          → 시드를 만들어 돌려주고 시작 시각 기록 (폰에서도 가능)
// POST { action: "submit", runs }   → 서버가 시드 + 입력 기록으로 처음부터 다시 돌려 버틴 시간을 확인 후 저장
// =============================================================

export const dynamic = "force-dynamic";

const RANK_LIMIT = 20;
const CLOCK_SLACK_MS = 1_500; // 화면 시계와 서버 시계 차이 허용
const SUBMIT_SLACK_MS = 60_000; // 죽은 뒤 제출까지 걸릴 수 있는 시간 (탭 전환 등)

type Session = { at: number; seed: number };
const globalForBamboo = globalThis as unknown as { _bambooStarts?: Map<number, Session> };
const starts = (globalForBamboo._bambooStarts ??= new Map<number, Session>());

type RankRow = { userId: number; nickname: string; timeMs: number; createdAt: string };

const weekStartSql = "DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)"; // 이번 주 월요일 0시

async function loadRanking(period: "week" | "all"): Promise<RankRow[]> {
  const pool = getPool();
  const inner = period === "week" ? `WHERE created_at >= ${weekStartSql}` : "";
  const outer = period === "week" ? `WHERE r.created_at >= ${weekStartSql}` : "";
  const [rows] = await pool.query(
    `SELECT r.user_id, r.nickname, r.time_ms, r.created_at
     FROM bamboo_records r
     JOIN (SELECT user_id, MAX(time_ms) AS best FROM bamboo_records ${inner} GROUP BY user_id) b
       ON b.user_id = r.user_id AND b.best = r.time_ms
     ${outer}
     ORDER BY r.time_ms DESC, r.created_at ASC`
  ) as [any[], unknown];
  const seen = new Set<number>();
  const result: RankRow[] = [];
  for (const r of rows) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    result.push({ userId: r.user_id, nickname: r.nickname, timeMs: r.time_ms, createdAt: r.created_at });
  }
  return result;
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const period = req.nextUrl.searchParams.get("period") === "all" ? "all" : "week";
  try {
    await ensureSchema();
    const all = await loadRanking(period);
    const myIndex = all.findIndex(r => r.userId === auth.session.userId);
    return NextResponse.json({
      period,
      ranking: all.slice(0, RANK_LIMIT),
      me: myIndex >= 0 ? { ...all[myIndex], rank: myIndex + 1 } : null,
      total: all.length,
    });
  } catch (err) {
    console.error("[minigame/bamboo]", err);
    return NextResponse.json({ error: "랭킹을 불러오지 못했어요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId, nickname } = auth.session;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  if (body.action === "start") {
    const seed = (Math.random() * 2 ** 31) | 0;
    starts.set(userId, { at: Date.now(), seed });
    return NextResponse.json({ seed });
  }
  if (body.action !== "submit") return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });

  const session = starts.get(userId);
  starts.delete(userId);
  if (!session) return NextResponse.json({ error: "기록을 확인할 수 없어요. 다시 해 주세요." }, { status: 400 });

  const ticks = replay(session.seed, body.runs);
  if (ticks === null) return NextResponse.json({ error: "기록이 이상해요. 다시 해 주세요." }, { status: 400 });
  const timeMs = ticksToMs(ticks);

  // 실제로 그만큼 시간이 흘렀는지 (빨리 감기 방지) + 너무 늦게 낸 기록 거절
  const played = Date.now() - session.at - COUNTDOWN_MS;
  if (played < timeMs - CLOCK_SLACK_MS || played > timeMs + SUBMIT_SLACK_MS + 10 * 60_000) {
    return NextResponse.json({ error: "기록 시간이 맞지 않아요. 다시 해 주세요." }, { status: 400 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const [prevRows] = await pool.query(
      "SELECT MAX(time_ms) AS best FROM bamboo_records WHERE user_id = ?", [userId]
    ) as [any[], unknown];
    const prevBest: number | null = prevRows[0]?.best ?? null;
    await pool.query(
      "INSERT INTO bamboo_records (user_id, nickname, time_ms, ticks) VALUES (?, ?, ?, ?)",
      [userId, nickname, timeMs, ticks]
    );
    const week = await loadRanking("week");
    const weekRank = week.findIndex(r => r.userId === userId) + 1;
    return NextResponse.json({
      timeMs,
      best: prevBest === null ? timeMs : Math.max(prevBest, timeMs),
      isNewBest: prevBest === null || timeMs > prevBest,
      weekRank: weekRank || null,
    });
  } catch (err) {
    console.error("[minigame/bamboo]", err);
    return NextResponse.json({ error: "기록 저장에 실패했어요." }, { status: 500 });
  }
}
