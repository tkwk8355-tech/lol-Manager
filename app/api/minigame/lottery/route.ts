import { NextRequest, NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db";
import { isAdminRole, requireAuth } from "@/lib/auth";
import { LotteryError, drawLottery, loadLotteryState, markLotteryDelivered, resetLottery } from "@/lib/lottery";

// =============================================================
// 미니게임: 경품뽑기 (20×20, 한 번에 100P)
// GET  /api/minigame/lottery                       → 지금 판 상태 (뽑힌 칸 · 남은 경품 · 내 포인트 · 가챠 쿠폰 · 최근 당첨)
// POST { action: "draw", boardId, idx }            → 한 칸 뽑기 → { prize, state }
// POST { action: "reset" }               (운영진) → 지금 판 닫고 새 판
// POST { action: "deliver", winId }      (운영진) → 1 · 2등 경품 전달 완료 표시
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    await ensureSchema();
    return NextResponse.json(await loadLotteryState(auth.session.userId, isAdminRole(auth.session.role)));
  } catch (err) {
    console.error("[minigame/lottery]", err);
    return NextResponse.json({ error: "경품뽑기를 불러오지 못했어요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId, nickname, role } = auth.session;
  const admin = isAdminRole(role);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  try {
    await ensureSchema();
    if (body.action === "draw") {
      const prize = await drawLottery(userId, nickname, Number(body.boardId), Number(body.idx));
      return NextResponse.json({ prize, state: await loadLotteryState(userId, admin) });
    }
    if (body.action === "reset" || body.action === "deliver") {
      if (!admin) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
      if (body.action === "reset") await resetLottery(userId);
      else await markLotteryDelivered(userId, Number(body.winId));
      return NextResponse.json({ state: await loadLotteryState(userId, admin) });
    }
    return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
  } catch (err) {
    if (err instanceof LotteryError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[minigame/lottery]", err);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
