import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { CATALOG_MAP, parseRoom } from "@/lib/roomShared";

// =============================================================
// 방꾸미기 > 놀러가기: 구경 갈 수 있는 사람 목록
// GET /api/room/visit → { people: [{ userId, nickname, frame, icon, decorated, itemCount, updatedAt, likes, notes }] }
//   likes = 받은 좋아요 수, notes = 방명록 글 수
// - 승인된 계정만 (가입 대기 · 내전 전용 계정 · 나 자신은 뺀다)
// - 직접 꾸민 방(저장한 적 있는 방)이 먼저, 그 안에서는 최근에 꾸민 순
// - 방 자체는 기존 GET /api/room?userId= 로 본다
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    await ensureSchema();
    const [rows] = await getPool().query(
      `SELECT u.id, u.nickname, r.frame, r.icon, r.wallpaper, r.flooring, r.items, r.size, r.updated_at,
              COALESCE(l.n, 0) AS likes, COALESCE(g.n, 0) AS notes
       FROM users u
       LEFT JOIN user_rooms r ON r.user_id = u.id
       LEFT JOIN (SELECT x.owner_id, COUNT(*) AS n FROM room_likes x JOIN users w ON w.id = x.user_id GROUP BY x.owner_id) l ON l.owner_id = u.id
       LEFT JOIN (SELECT x.owner_id, COUNT(*) AS n FROM room_guestbook x JOIN users w ON w.id = x.user_id GROUP BY x.owner_id) g ON g.owner_id = u.id
       WHERE u.id <> ? AND u.status <> 'pending' AND u.scrim_only = 0`,
      [auth.session.userId]
    ) as [any[], unknown];

    const people = rows.map(r => ({
      userId: r.id as number,
      nickname: r.nickname as string,
      frame: r.frame && CATALOG_MAP[r.frame]?.cat === "frame" ? r.frame : null,
      icon: r.icon && CATALOG_MAP[r.icon]?.cat === "icon" ? r.icon : null,
      decorated: r.items != null, // 배치를 한 번이라도 저장했으면 직접 꾸민 방
      itemCount: parseRoom(r.wallpaper, r.flooring, r.items).items.length,
      size: Number(r.size ?? 8),
      updatedAt: r.items != null && r.updated_at ? new Date(r.updated_at).toISOString() : null,
      likes: Number(r.likes),
      notes: Number(r.notes),
    }));
    people.sort((a, b) =>
      Number(b.decorated) - Number(a.decorated)
      || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")
      || a.nickname.localeCompare(b.nickname, "ko"));
    return NextResponse.json({ people });
  } catch (err) {
    console.error("[room/visit]", err);
    return NextResponse.json({ error: "목록을 불러오지 못했어요." }, { status: 500 });
  }
}
