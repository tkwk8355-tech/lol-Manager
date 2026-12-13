import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { saveTimeRecord, timeRankingResponse } from "@/lib/timeRank";
import { SICHUAN_COUNTDOWN_MS, SICHUAN_TOTAL_PAIRS, replaySichuan } from "@/lib/sichuanShared";

// =============================================================
// 미니게임: 사천성 1~8단계 — 기록 저장 + 랭킹 (시간이 짧을수록 위)
// GET  /api/minigame/sichuan?period=week|all → 랭킹(1인 최단 기록) + 내 순위
// POST { action: "start" }                    → 시드(판 8개를 만드는 값) + 시작 시각 기록
// POST { action: "submit", timeMs, stages }   → 서버가 8단계를 처음부터 따라가 확인한 뒤 저장
// =============================================================

export const dynamic = "force-dynamic";

const MIN_MS_PER_PAIR = 150; // 사람 손으로는 이보다 빠를 수 없다
const MAX_PLAY_MS = 60 * 60_000;
const CLOCK_SLACK_MS = 1_500; // 화면 시계와 서버 시계 차이 허용
const SUBMIT_SLACK_MS = 15_000; // 끝난 뒤 제출까지 걸릴 수 있는 시간

type Session = { at: number; seed: number };
const g = globalThis as unknown as { _sichuanStarts?: Map<number, Session> };
const starts = (g._sichuanStarts ??= new Map<number, Session>());

export async function GET(req: NextRequest) {
  return timeRankingResponse(req, "sichuan_records", "sichuan");
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId, nickname } = auth.session;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  if (body.action === "start") {
    const seed = (Math.random() * 0x7fffffff) | 0;
    starts.set(userId, { at: Date.now(), seed });
    return NextResponse.json({ seed });
  }
  if (body.action !== "submit") return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });

  const session = starts.get(userId);
  const timeMs = typeof body.timeMs === "number" && Number.isInteger(body.timeMs) ? body.timeMs : null;
  if (!session || timeMs === null) return NextResponse.json({ error: "기록을 확인할 수 없어요. 다시 해 주세요." }, { status: 400 });
  starts.delete(userId);

  // 서버가 잰 시간(시작 요청 ~ 지금)과 화면이 보낸 기록이 맞는지
  const played = Date.now() - session.at - SICHUAN_COUNTDOWN_MS;
  const plausible = timeMs >= SICHUAN_TOTAL_PAIRS * MIN_MS_PER_PAIR && timeMs <= MAX_PLAY_MS
    && timeMs <= played + CLOCK_SLACK_MS && timeMs >= played - SUBMIT_SLACK_MS;
  if (!plausible) return NextResponse.json({ error: "기록 시간이 맞지 않아요. 다시 해 주세요." }, { status: 400 });

  const replay = replaySichuan(session.seed, body.stages);
  if (!replay) return NextResponse.json({ error: "기록이 이상해요. 다시 해 주세요." }, { status: 400 });

  try {
    const record = await saveTimeRecord("sichuan_records", userId, nickname, timeMs, { moves: replay.moves, shuffles: replay.shuffles });
    return NextResponse.json({ ...record, moves: replay.moves, shuffles: replay.shuffles });
  } catch (err) {
    console.error("[minigame/sichuan]", err);
    return NextResponse.json({ error: "기록 저장에 실패했어요." }, { status: 500 });
  }
}
