import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { listActivity, listActivityEarnLogs } from "@/lib/activityScore";

export const dynamic = "force-dynamic";

// =============================================================
// 활동티어 (포인트 > 활동티어 탭)
// GET                    → 클랜원 모두의 활동 점수 · 판수 (로그인한 클랜원 누구나, 주장 · 내전 계정 제외)
// GET ?memberId=1        → 그 사람의 조정 내역 + 활동 점수에 들어간 적립 기록 (운영진만)
// POST { memberId, delta, comment } → 활동 점수 조정 (운영진만, 포인트는 그대로)
// DELETE ?id=1           → 조정 취소 (운영진만)
// =============================================================

const isStaffRole = (role: string) => role === "admin" || role === "subadmin";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (auth.session.role === "captain") return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  await ensureSchema();
  const pool = getPool();
  const memberId = Number(new URL(req.url).searchParams.get("memberId"));

  if (memberId) {
    if (!isStaffRole(auth.session.role)) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    const [rows] = (await pool.query(
      `SELECT l.id, l.delta, l.comment, DATE_FORMAT(l.created_at, '%Y-%m-%d %H:%i') AS created_at,
              COALESCE((SELECT a.game_name FROM accounts a WHERE a.member_id = u.member_id AND a.is_main = 1 LIMIT 1), u.nickname) AS given_by
       FROM activity_adjust_logs l LEFT JOIN users u ON u.id = l.given_by
       WHERE l.member_id = ? ORDER BY l.id DESC`,
      [memberId]
    )) as [any[], any];
    return NextResponse.json({
      logs: rows.map(r => ({ id: r.id, delta: Number(r.delta), comment: r.comment, createdAt: r.created_at, givenBy: r.given_by ?? null })),
      earned: await listActivityEarnLogs(pool, memberId),
    });
  }

  // 보유 포인트(totalPoints)는 활동티어 화면에 안 보낸다
  const members = (await listActivity(pool)).map(r => {
    const { totalPoints, ...row } = r;
    void totalPoints;
    return row;
  });
  return NextResponse.json({ members });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (!isStaffRole(auth.session.role)) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const memberId = Number(body.memberId);
  const delta = Math.trunc(Number(body.delta));
  const comment = String(body.comment ?? "").trim().slice(0, 255);
  if (!memberId || !delta || !comment) return NextResponse.json({ error: "클랜원, 점수(0 말고), 사유를 입력하세요." }, { status: 400 });
  if (Math.abs(delta) > 100_000) return NextResponse.json({ error: "점수가 너무 커요." }, { status: 400 });
  await ensureSchema();
  const pool = getPool();
  const [rows] = (await pool.query("SELECT id FROM members WHERE id = ?", [memberId])) as [any[], any];
  if (!rows[0]) return NextResponse.json({ error: "없는 클랜원입니다." }, { status: 404 });
  await pool.query(
    "INSERT INTO activity_adjust_logs (member_id, delta, comment, given_by) VALUES (?, ?, ?, ?)",
    [memberId, delta, comment, auth.session.userId]
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (!isStaffRole(auth.session.role)) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "id 필수" }, { status: 400 });
  await ensureSchema();
  await getPool().query("DELETE FROM activity_adjust_logs WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
