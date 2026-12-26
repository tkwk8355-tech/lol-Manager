import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { saveTimeRecord, timeRankingResponse } from "@/lib/timeRank";
import { MemoryGameError, flipMemory, startMemory } from "@/lib/memoryGame";

// =============================================================
// 미니게임: 카드 짝 맞추기 — 기록 저장 + 랭킹 (시간이 짧을수록 위)
// GET  /api/minigame/memory?period=week|all → 랭킹(1인 최단 기록) + 내 순위
// POST { action: "start" }            → 새 판 (카드 24장의 위치 faces도 같이 보냄)
// POST { action: "flip", index }      → 서버 쪽 판에도 뒤집기 반영 (시간 재기 · 확인용). 마지막 짝이면 기록 저장 결과도 같이
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return timeRankingResponse(req, "memory_records", "memory");
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  // 뒤집기는 자주 오니까 DB 조회 없이 쿠키 서명만 확인한다 (요청이 밀리면 서버가 재는 시간이 늘어난다).
  // 판 시작 · 기록 저장은 그대로 DB로 계정 상태까지 확인한다.
  if (body.action === "flip") {
    const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (!session || session.scrimOnly) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    return flipResponse(req, session.userId, body);
  }

  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (body.action === "start") return NextResponse.json(startMemory(auth.session.userId));
  return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
}

async function flipResponse(req: NextRequest, userId: number, body: Record<string, unknown>) {
  try {
    const flip = flipMemory(userId, body.index);
    if (!flip.done || flip.timeMs === null) return NextResponse.json(flip);
    // 마지막 짝: 기록은 DB로 계정 상태까지 확인한 뒤에 저장
    const auth = await requireAuth(req);
    if (!auth.ok) return NextResponse.json({ ...flip, recordError: "로그인 상태를 확인하지 못해 기록을 저장하지 못했어요." });
    try {
      const record = await saveTimeRecord("memory_records", userId, auth.session.nickname, flip.timeMs, { flips: flip.flips });
      return NextResponse.json({ ...flip, record: { ...record, flips: flip.flips } });
    } catch (err) {
      console.error("[minigame/memory]", err);
      return NextResponse.json({ ...flip, recordError: "기록 저장에 실패했어요." });
    }
  } catch (err) {
    if (err instanceof MemoryGameError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[minigame/memory]", err);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
