import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAdmin, invalidateUserState } from "@/lib/auth";

export const dynamic = "force-dynamic";

// GET — 전체 로그인 계정 목록
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await ensureSchema();
    const pool = getPool();
    // 승인 대기 계정을 맨 위에. 연동된 클랜원 이름과 롤 계정(본계정 우선)도 같이 보여준다 (가입 승인 때 확인용)
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.nickname, u.role, u.scrim_only, u.show_roster, u.status, u.created_at,
              u.member_id, m.nickname AS member_nickname,
              (SELECT CONCAT(a.game_name, '#', a.tag_line) FROM accounts a WHERE a.member_id = u.member_id ORDER BY a.is_main DESC, a.id ASC LIMIT 1) AS riot_id
       FROM users u
       LEFT JOIN members m ON m.id = u.member_id
       ORDER BY (u.status = 'pending') DESC, u.id ASC`
    ) as [any[], any];
    return NextResponse.json({
      users: rows.map((r) => ({
        id: r.id, username: r.username, nickname: r.nickname,
        role: r.role, scrimOnly: !!r.scrim_only, showRoster: !!r.show_roster, status: r.status ?? "active", createdAt: r.created_at,
        memberId: r.member_id ?? null, memberNickname: r.member_nickname ?? null, riotId: r.riot_id ?? null,
      })),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}

// PUT — 역할 변경
export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  // admin만 역할 변경 가능 (subadmin은 불가)
  if (auth.session.role !== "admin") {
    return NextResponse.json({ error: "최고 운영진만 역할을 변경할 수 있습니다." }, { status: 403 });
  }
  try {
    const { userId, role, approve, showRoster, linkMemberId } = await req.json();
    // 클랜원 연동 바꾸기 (null이면 연동 해제). 클랜원 1명당 계정 1개만 가능
    if (linkMemberId !== undefined) {
      await ensureSchema();
      const pool = getPool();
      const mid = linkMemberId === null ? null : Number(linkMemberId);
      if (mid !== null) {
        const [mrows] = await pool.query("SELECT id FROM members WHERE id = ?", [mid]) as [any[], any];
        if (!mrows[0]) return NextResponse.json({ error: "없는 클랜원입니다." }, { status: 404 });
        const [urows] = await pool.query("SELECT username FROM users WHERE member_id = ? AND id <> ?", [mid, Number(userId)]) as [any[], any];
        if (urows[0]) return NextResponse.json({ error: `이미 "${urows[0].username}" 계정과 연동된 클랜원입니다.` }, { status: 409 });
      }
      await pool.query("UPDATE users SET member_id = ? WHERE id = ?", [mid, Number(userId)]);
      invalidateUserState(Number(userId));
      return NextResponse.json({ ok: true });
    }
    // 승인 처리
    if (approve) {
      await ensureSchema();
      const pool = getPool();
      await pool.query("UPDATE users SET status = 'active' WHERE id = ?", [Number(userId)]); invalidateUserState(Number(userId));
      return NextResponse.json({ ok: true });
    }
    // show_roster 토글
    if (showRoster !== undefined) {
      await ensureSchema();
      const pool = getPool();
      await pool.query("UPDATE users SET show_roster = ? WHERE id = ?", [showRoster ? 1 : 0, Number(userId)]);
      return NextResponse.json({ ok: true });
    }
    if (!userId || !["admin", "subadmin", "member", "captain", "scrim", "away"].includes(role)) {
      return NextResponse.json({ error: "userId, role 필수" }, { status: 400 });
    }
    if (userId === auth.session.userId) {
      return NextResponse.json({ error: "본인 역할은 변경할 수 없습니다." }, { status: 400 });
    }
    await ensureSchema();
    const pool = getPool();
    // 외출로 바꿀 때 마지막 운영진이면 막는다 (운영진이 아무도 로그인 못 하게 되지 않도록)
    if (role === "away") {
      const [cur] = await pool.query("SELECT role FROM users WHERE id = ?", [Number(userId)]) as [any[], any];
      if (cur[0]?.role === "admin") {
        const [adminRows] = await pool.query("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'") as [any[], any];
        if (adminRows[0].c <= 1) return NextResponse.json({ error: "마지막 운영진 계정은 외출로 바꿀 수 없습니다." }, { status: 400 });
      }
    }
    if (role === "scrim") {
      await pool.query("UPDATE users SET role = 'member', scrim_only = 1 WHERE id = ?", [Number(userId)]); invalidateUserState(Number(userId));
    } else {
      await pool.query("UPDATE users SET role = ?, scrim_only = 0 WHERE id = ?", [role, Number(userId)]); invalidateUserState(Number(userId));
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "역할 변경 실패" }, { status: 500 });
  }
}

// DELETE ?id=1 — 로그인 계정 삭제
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!id) return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });
    if (id === auth.session.userId) {
      return NextResponse.json({ error: "본인 계정은 삭제할 수 없습니다." }, { status: 400 });
    }
    await ensureSchema();
    const pool = getPool();
    const [rows] = await pool.query("SELECT role FROM users WHERE id = ?", [id]) as [any[], any];
    if (!rows[0]) return NextResponse.json({ error: "존재하지 않는 계정입니다." }, { status: 404 });
    if (rows[0].role === "admin") {
      const [adminRows] = await pool.query("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'") as [any[], any];
      if (adminRows[0].c <= 1) return NextResponse.json({ error: "마지막 운영진 계정은 삭제할 수 없습니다." }, { status: 400 });
    }
    await pool.query("DELETE FROM users WHERE id = ?", [id]);
    invalidateUserState(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "삭제 실패" }, { status: 500 });
  }
}
