import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { CATALOG_MAP } from "@/lib/roomShared";

// =============================================================
// 여러 사람의 프로필(닉네임 · 아이콘 · 테두리)을 한 번에 가져온다.
// GET /api/room/profiles?ids=1,2,3 → { profiles: { "1": { nickname, frame, icon }, ... } }
// 미니게임 랭킹처럼 이름 옆에 프로필 동그라미를 보여줄 때 쓴다.
// =============================================================

export const dynamic = "force-dynamic";

const MAX_IDS = 100;

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const ids = [...new Set(
    String(req.nextUrl.searchParams.get("ids") ?? "").split(",").map(Number).filter(n => Number.isInteger(n) && n > 0),
  )].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ profiles: {} });
  try {
    await ensureSchema();
    const [rows] = await getPool().query(
      `SELECT u.id, u.nickname, r.frame, r.icon
       FROM users u LEFT JOIN user_rooms r ON r.user_id = u.id
       WHERE u.id IN (?)`,
      [ids],
    ) as [any[], unknown];
    const profiles = Object.fromEntries(rows.map(r => [r.id, {
      nickname: r.nickname as string,
      frame: r.frame && CATALOG_MAP[r.frame]?.cat === "frame" ? r.frame : null,
      icon: r.icon && CATALOG_MAP[r.icon]?.cat === "icon" ? r.icon : null,
    }]));
    return NextResponse.json({ profiles });
  } catch (err) {
    console.error("[room/profiles]", err);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
