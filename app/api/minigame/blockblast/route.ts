import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { MIN_MS_PER_MOVE, replayBb } from "@/lib/blockblastShared";

// =============================================================
// 미니게임: 블록블라스트 — 기록 저장 + 랭킹 (점수가 높을수록 위)
// GET  /api/minigame/blockblast?period=week|all → 랭킹(1인 최고 기록) + 내 순위
// POST { action: "start" }           → 시드를 만들어 돌려주고 시작 시각 기록 (폰에서도 가능 · 시간 제한 없음)
// POST { action: "submit", moves }   → 서버가 시드 + 놓기 기록([칸, x, y])을 처음부터 다시 돌려 점수를 확인 후 저장
//                                       (게임 오버까지 간 기록만 받는다)
//   - 점수는 서버가 다시 돌려서 계산하므로 오래 걸린 판도 받는다. 사람이 못 놓을 만큼 빠른 판만 거절.
//   - 같은 판을 다시 보내면 (응답을 못 받아 '다시 보내기') 새로 저장하지 않고 처음 저장한 결과를 그대로 돌려준다.
// =============================================================

export const dynamic = "force-dynamic";

const RANK_LIMIT = 20;
const CLOCK_SLACK_MS = 2_000;

type Saved = { key: string; result: Record<string, unknown> };
type Session = { at: number; seed: number; saved?: Saved };
const globalForBb = globalThis as unknown as { _blockblastStarts?: Map<number, Session> };
const starts = (globalForBb._blockblastStarts ??= new Map<number, Session>());

type RankRow = { userId: number; nickname: string; score: number; createdAt: string };

const weekStartSql = "DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)"; // 이번 주 월요일 0시

async function loadRanking(period: "week" | "all"): Promise<RankRow[]> {
  const pool = getPool();
  const inner = period === "week" ? `WHERE created_at >= ${weekStartSql}` : "";
  const outer = period === "week" ? `WHERE r.created_at >= ${weekStartSql}` : "";
  const [rows] = await pool.query(
    `SELECT r.user_id, r.nickname, r.score, r.created_at
     FROM blockblast_records r
     JOIN (SELECT user_id, MAX(score) AS best FROM blockblast_records ${inner} GROUP BY user_id) b
       ON b.user_id = r.user_id AND b.best = r.score
     ${outer}
     ORDER BY r.score DESC, r.created_at ASC`
  ) as [any[], unknown];
  const seen = new Set<number>();
  const result: RankRow[] = [];
  for (const r of rows) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    result.push({ userId: r.user_id, nickname: r.nickname, score: r.score, createdAt: r.created_at });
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
    console.error("[minigame/blockblast]", err);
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
  if (!session) return NextResponse.json({ error: "기록을 확인할 수 없어요. 다시 해 주세요." }, { status: 400 });
  const key = JSON.stringify(body.moves);
  if (session.saved) {
    if (session.saved.key === key) return NextResponse.json(session.saved.result); // 다시 보내기: 이미 저장됨
    return NextResponse.json({ error: "이미 기록을 저장한 판이에요. 새로 시작해 주세요." }, { status: 400 });
  }

  const rep = replayBb(session.seed, body.moves);
  if (!rep) return NextResponse.json({ error: "기록이 이상해요. 다시 해 주세요." }, { status: 400 });

  // 사람이 놓을 수 있는 속도인지만 본다 (자동 입력 방지). 오래 걸린 건 괜찮다
  const played = Date.now() - session.at;
  if (played < rep.moves * MIN_MS_PER_MOVE - CLOCK_SLACK_MS) {
    starts.delete(userId);
    return NextResponse.json({ error: "기록 시간이 맞지 않아요. 다시 해 주세요." }, { status: 400 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const [prevRows] = await pool.query("SELECT MAX(score) AS best FROM blockblast_records WHERE user_id = ?", [userId]) as [any[], unknown];
    const prevBest: number | null = prevRows[0]?.best ?? null;
    await pool.query(
      "INSERT INTO blockblast_records (user_id, nickname, score, moves, lines_cleared) VALUES (?, ?, ?, ?, ?)",
      [userId, nickname, rep.score, rep.moves, rep.lines]
    );
    const week = await loadRanking("week");
    const weekRank = week.findIndex(r => r.userId === userId) + 1;
    const result = {
      score: rep.score,
      best: prevBest === null ? rep.score : Math.max(prevBest, rep.score),
      isNewBest: prevBest === null || rep.score > prevBest,
      weekRank: weekRank || null,
    };
    session.saved = { key, result };
    return NextResponse.json(result);
  } catch (err) {
    console.error("[minigame/blockblast]", err);
    return NextResponse.json({ error: "기록 저장에 실패했어요.", retry: true }, { status: 500 });
  }
}
