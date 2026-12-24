import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { isAdminRole, requireAuth, type SessionPayload } from "@/lib/auth";
import {
  GUESTBOOK_COOLDOWN_SEC, GUESTBOOK_MAX_LEN, GUESTBOOK_PAGE, cleanGuestbookText, hasVisibleText, type GuestbookEntry,
} from "@/lib/roomSocialShared";

// =============================================================
// 방꾸미기 > 좋아요 · 방명록 (집주인 한 명 단위. 옆방이 있어도 하나로 센다)
// GET  /api/room/social?userId=3             → { likes, liked, total, entries, hasMore } (방명록은 최신순)
// GET  /api/room/social?userId=3&before=120  → 120번 글보다 오래된 글 (더 보기)
// POST { action: "like", userId, on }        → 좋아요 누르기(on: true) / 취소(false). 자기 집에는 못 누른다
// POST { action: "write", userId, message }  → 한마디 남기기 (GUESTBOOK_MAX_LEN자, GUESTBOOK_COOLDOWN_SEC초 간격)
// POST { action: "delete", id }              → 지우기 (글쓴이 · 집주인 · 운영진)
// - 방을 구경할 수 있는 사람(requireAuth)이면 누구나. 포인트는 주지 않는다
// =============================================================

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const idOf = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

/** 놀러 갈 수 있는 집인지 (놀러가기 목록과 같은 기준: 승인된 계정, 내전 전용 계정 제외) */
async function ownerExists(userId: number): Promise<boolean> {
  const [rows] = await getPool().query(
    "SELECT id FROM users WHERE id = ? AND status <> 'pending' AND scrim_only = 0", [userId]
  ) as [any[], unknown];
  return rows.length > 0;
}

// 탈퇴한 계정의 좋아요 · 글은 users와 묶어서 세면서 자연히 빠진다
async function loadLikes(ownerId: number, me: number) {
  const [[row]] = await getPool().query(
    "SELECT COUNT(*) AS n, COALESCE(SUM(l.user_id = ?), 0) AS mine FROM room_likes l JOIN users u ON u.id = l.user_id WHERE l.owner_id = ?",
    [me, ownerId]
  ) as [any[], unknown];
  return { likes: Number(row.n), liked: Number(row.mine) > 0 };
}

async function loadTotal(ownerId: number): Promise<number> {
  const [[row]] = await getPool().query(
    "SELECT COUNT(*) AS n FROM room_guestbook g JOIN users u ON u.id = g.user_id WHERE g.owner_id = ?", [ownerId]
  ) as [any[], unknown];
  return Number(row.n);
}

const canDelete = (s: SessionPayload, ownerId: number, writerId: number) =>
  s.userId === writerId || s.userId === ownerId || isAdminRole(s.role);

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const me = auth.session.userId;
  const q = req.nextUrl.searchParams;
  const ownerId = idOf(q.get("userId") ?? me);
  const before = q.has("before") ? idOf(q.get("before")) : null;
  if (!ownerId || before === 0) return bad("잘못된 요청");
  try {
    await ensureSchema();
    if (!(await ownerExists(ownerId))) return bad("없는 사용자예요.", 404);
    const [rows] = await getPool().query(
      `SELECT g.id, g.user_id, u.nickname, g.message, UNIX_TIMESTAMP(g.created_at) AS at
       FROM room_guestbook g JOIN users u ON u.id = g.user_id
       WHERE g.owner_id = ?${before ? " AND g.id < ?" : ""}
       ORDER BY g.id DESC LIMIT ?`,
      [ownerId, ...(before ? [before] : []), GUESTBOOK_PAGE + 1] // 한 개 더 읽어서 더 있는지 본다
    ) as [any[], unknown];
    const entries: GuestbookEntry[] = rows.slice(0, GUESTBOOK_PAGE).map(r => ({
      id: r.id, userId: r.user_id, nickname: r.nickname, message: r.message, at: Number(r.at) * 1000,
      canDelete: canDelete(auth.session, ownerId, r.user_id),
    }));
    return NextResponse.json({
      ...(await loadLikes(ownerId, me)), total: await loadTotal(ownerId), entries, hasMore: rows.length > GUESTBOOK_PAGE,
    });
  } catch (err) {
    console.error("[room/social]", err);
    return bad("방명록을 불러오지 못했어요.", 500);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId: me, nickname } = auth.session;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return bad("잘못된 요청");
  try {
    await ensureSchema();
    const pool = getPool();

    // ---------- 지우기 ----------
    if (body.action === "delete") {
      const id = idOf(body.id);
      if (!id) return bad("잘못된 요청");
      const [[row]] = await pool.query("SELECT owner_id, user_id FROM room_guestbook WHERE id = ?", [id]) as [any[], unknown];
      if (!row) return bad("이미 지워진 글이에요.", 404);
      if (!canDelete(auth.session, row.owner_id, row.user_id)) return bad("내가 쓴 글이나 내 방의 글만 지울 수 있어요.", 403);
      await pool.query("DELETE FROM room_guestbook WHERE id = ?", [id]);
      return NextResponse.json({ ok: true, total: await loadTotal(row.owner_id) });
    }

    if (body.action !== "like" && body.action !== "write") return bad("알 수 없는 요청");
    const ownerId = idOf(body.userId);
    if (!ownerId) return bad("잘못된 요청");
    if (!(await ownerExists(ownerId))) return bad("없는 사용자예요.", 404);

    // ---------- 좋아요 ----------
    // 화면이 원하는 상태(on)를 보내므로 연달아 눌리거나 두 창에서 눌러도 꼬이지 않는다. 중복은 PRIMARY KEY가 막는다
    if (body.action === "like") {
      if (ownerId === me) return bad("내 방에는 좋아요를 누를 수 없어요.");
      if (typeof body.on !== "boolean") return bad("잘못된 요청");
      await pool.query(
        body.on
          ? "INSERT IGNORE INTO room_likes (owner_id, user_id) VALUES (?, ?)"
          : "DELETE FROM room_likes WHERE owner_id = ? AND user_id = ?",
        [ownerId, me]
      );
      return NextResponse.json({ ok: true, ...(await loadLikes(ownerId, me)) });
    }

    // ---------- 한마디 남기기 ----------
    const message = cleanGuestbookText(body.message);
    if (!hasVisibleText(message)) return bad("한마디를 적어 주세요.");
    if (message.length > GUESTBOOK_MAX_LEN) return bad(`${GUESTBOOK_MAX_LEN}자까지 적을 수 있어요.`);
    const conn = await pool.getConnection();
    let entry: GuestbookEntry;
    try {
      await conn.beginTransaction();
      // 내 계정 줄을 잠가서, 동시에 여러 번 보내도 간격 검사를 한 번씩 차례로 받게 한다
      await conn.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [me]);
      const [[last]] = await conn.query(
        "SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS sec FROM room_guestbook WHERE user_id = ? ORDER BY id DESC LIMIT 1", [me]
      ) as [any[], unknown];
      const wait = last ? GUESTBOOK_COOLDOWN_SEC - Number(last.sec) : 0;
      if (wait > 0) {
        await conn.rollback();
        return bad(`조금 천천히 남겨 주세요. ${Math.min(wait, GUESTBOOK_COOLDOWN_SEC)}초 뒤에 다시 쓸 수 있어요.`, 429);
      }
      const [ins] = await conn.query(
        "INSERT INTO room_guestbook (owner_id, user_id, message) VALUES (?, ?, ?)", [ownerId, me, message]
      ) as [any, unknown];
      await conn.commit();
      entry = { id: ins.insertId, userId: me, nickname, message, at: Date.now(), canDelete: true };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
    return NextResponse.json({ ok: true, entry, total: await loadTotal(ownerId) });
  } catch (err) {
    console.error("[room/social]", err);
    return bad("처리하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
  }
}
