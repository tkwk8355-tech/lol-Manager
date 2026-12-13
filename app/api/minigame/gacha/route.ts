import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { GACHA_BOXES, GACHA_COST, GACHA_ENABLED, GACHA_POINT_PRICE, GACHA_TICKET_PACKS, isBoxOpen, isGachaBox, ticketPackOf } from "@/lib/gachaShared";
import { buyGachaTickets, countGachaCoupons, loadGachaPoints, spendGachaCoupon } from "@/lib/gacha";

// =============================================================
// 가챠샵
// GET  /api/minigame/gacha        → { enabled, cost, coupons, pointPrice, points } (내 남은 가챠 쿠폰 수 · 내 포인트, 연동 안 됐으면 points = null)
// POST { box: "furniture" | "han" | "lck" | "dolls", pay?: "points" } → 쿠폰 1장 쓰고 뽑기 → { ok, remaining, prize, points }
// POST { action: "buy", count: 1 | 5 | 10 } → 가챠권 묶음 구매 (GACHA_TICKET_PACKS) → { ok, coupons, points }
//      쿠폰이 없을 때 pay: "points" 면 GACHA_POINT_PRICE 포인트를 내고 돌린다
//      열린 뽑기(GACHA_ENABLED 또는 box.open)만. 안 열린 뽑기는 403.
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    const [coupons, points] = await Promise.all([countGachaCoupons(auth.session.userId), loadGachaPoints(auth.session.userId)]);
    return NextResponse.json({ enabled: GACHA_ENABLED, cost: GACHA_COST, coupons, pointPrice: GACHA_POINT_PRICE, points });
  } catch (err) {
    console.error("[minigame/gacha]", err);
    return NextResponse.json({ error: "쿠폰 정보를 불러오지 못했어요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as { box?: unknown; pay?: unknown; action?: unknown; count?: unknown } | null;

  // 가챠권 묶음 구매
  if (body?.action === "buy") {
    const pack = ticketPackOf(body.count);
    if (!pack) return NextResponse.json({ error: `가챠권은 ${GACHA_TICKET_PACKS.map(p => `${p.count}장`).join(" · ")}으로만 살 수 있어요.` }, { status: 400 });
    try {
      const r = await buyGachaTickets(auth.session.userId, pack.count, pack.price);
      if (!r.ok) {
        const error = r.reason === "no_member"
          ? "클랜원 명단과 연동된 계정만 포인트로 살 수 있어요. 운영진에게 연동을 요청해 주세요."
          : `포인트가 부족해요. (${pack.price}P 필요)`;
        return NextResponse.json({ error }, { status: 409 });
      }
      return NextResponse.json({ ok: true, coupons: r.coupons, points: r.points });
    } catch (err) {
      console.error("[minigame/gacha buy]", err);
      return NextResponse.json({ error: "서버 오류" }, { status: 500 });
    }
  }

  if (!isGachaBox(body?.box)) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  if (!isBoxOpen(GACHA_BOXES.find(b => b.key === body.box))) {
    return NextResponse.json({ error: "이 뽑기는 패치 예정이에요. 조금만 기다려 주세요!" }, { status: 403 });
  }
  try {
    const result = await spendGachaCoupon(auth.session.userId, body.box, body.pay === "points");
    if (!result.ok) {
      const error =
        result.reason === "no_coupon" ? `가챠 쿠폰이 없어요. (${GACHA_POINT_PRICE}P로 돌릴 수 있어요)`
        : result.reason === "no_member" ? "클랜원 명단과 연동된 계정만 포인트로 돌릴 수 있어요. 운영진에게 연동을 요청해 주세요."
        : result.reason === "no_points" ? `포인트가 부족해요. (${GACHA_POINT_PRICE}P 필요)`
        : "이 뽑기의 가구를 전부 다 모았어요! (쿠폰 · 포인트는 쓰지 않았어요)";
      return NextResponse.json({ error }, { status: 409 });
    }
    return NextResponse.json({ ok: true, remaining: result.remaining, prize: result.prize, points: result.points });
  } catch (err) {
    console.error("[minigame/gacha]", err);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
