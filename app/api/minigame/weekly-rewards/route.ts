import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isWeeklyGame, loadLastWinners, settleWeeklyRewards } from "@/lib/weeklyReward";

// =============================================================
// 미니게임 주간 보상: 지난주 1~3등 (순위 패널 아래 '지난주 수상자')
// GET /api/minigame/weekly-rewards?game=aim → { weekStart, winners } | { weekStart: null, winners: [] }
// 스케줄러가 놓친 주가 있을 수 있으니 여기서도 정산을 한 번 확인한다 (이미 줬으면 아무것도 안 함).
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const game = req.nextUrl.searchParams.get("game");
  if (!isWeeklyGame(game)) return NextResponse.json({ error: "알 수 없는 게임" }, { status: 400 });
  try {
    await settleWeeklyRewards().catch(err => console.error("[minigame/weekly-rewards] 정산", err));
    const last = await loadLastWinners(game);
    return NextResponse.json(last ?? { weekStart: null, winners: [] });
  } catch (err) {
    console.error("[minigame/weekly-rewards]", err);
    return NextResponse.json({ error: "불러오지 못했어요." }, { status: 500 });
  }
}
