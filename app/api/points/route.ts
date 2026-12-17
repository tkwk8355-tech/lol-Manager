import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { givePoints } from "@/lib/points";
import { listActivity } from "@/lib/activityScore";

export const dynamic = "force-dynamic";

// GET /api/points?ranking=1    — 포인트 현황 (닉네임 · 포인트만, 로그인한 클랜원 누구나)
// GET /api/points?memberId=1  — 특정 클랜원 포인트 로그 (운영진만)
// GET /api/points              — 전체 로그 (운영진만)
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  await ensureSchema();
  const pool = getPool();
  const sp0 = new URL(req.url).searchParams;
  const isStaff = auth.session.role === "admin" || auth.session.role === "subadmin";

  // 포인트 현황: 일반 클랜원도 볼 수 있게 닉네임(본계정) · 포인트만 준다. 탈퇴 · 블랙은 뺀다.
  if (sp0.get("ranking")) {
    if (auth.session.role === "captain") return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    // 활동티어 점수도 같이 준다 (포인트 앞 티어 배지는 이제 활동 점수 기준 — 포인트를 써도 안 내려감)
    const rows = await listActivity(pool);
    return NextResponse.json({
      members: rows
        .sort((a, b) => b.totalPoints - a.totalPoints || a.id - b.id)
        .map(r => ({ id: r.id, nickname: r.nickname, totalPoints: r.totalPoints, activityScore: r.score })),
    });
  }

  // 여기부터는 적립 로그: 운영진만
  if (!isStaff) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  const memberId = sp0.get("memberId");

  if (memberId) {
    const [logs] = await pool.query(
      `SELECT pl.id, pl.points, pl.type, pl.games, pl.comment, pl.created_at,
              m2.nickname AS given_by_name
       FROM point_logs pl
       LEFT JOIN users u ON u.id = pl.given_by
       LEFT JOIN members m2 ON m2.id = u.member_id
       WHERE pl.member_id = ?
       ORDER BY pl.created_at DESC`,
      [memberId]
    ) as [any[], any];
    const [totRows] = await pool.query(
      `SELECT total_points FROM members WHERE id = ?`, [memberId]
    ) as [any[], any];
    return NextResponse.json({ logs, totalPoints: totRows[0]?.total_points ?? 0 });
  }

  // 전체 로그 (운영진만)
  const sp = sp0;
  const offset = Math.max(0, Number(sp.get("offset") ?? 0));
  // 필터: search(클랜원 이름 일부), type(로그 타입), from/to(YYYY-MM-DD, 화면에 보이는 시간 기준 날짜)
  const search = (sp.get("search") ?? "").trim();
  const type = (sp.get("type") ?? "").trim();
  const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const from = (sp.get("from") ?? "").trim();
  const to = (sp.get("to") ?? "").trim();
  const conds = [`(pl.points != 0 OR pl.type IN ('rookie_session', 'flex', 'solo', 'normal', 'aram'))`];
  const searchParam: (string | number)[] = [];
  if (search) {
    conds.push(`(SELECT a.game_name FROM accounts a WHERE a.member_id = pl.member_id AND a.is_main = 1 LIMIT 1) LIKE ?`);
    searchParam.push(`%${search}%`);
  }
  if (type && /^[a-z_]{1,20}$/.test(type)) {
    conds.push(`pl.type = ?`);
    searchParam.push(type);
  }
  if (isDate(from)) {
    conds.push(`pl.created_at >= ?`);
    searchParam.push(`${from} 00:00:00`);
  }
  if (isDate(to)) {
    conds.push(`pl.created_at < DATE_ADD(?, INTERVAL 1 DAY)`);
    searchParam.push(to);
  }
  const whereClause = `WHERE ${conds.join(" AND ")}`;
  const [totalRows] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM point_logs pl ${whereClause}`,
    searchParam
  ) as [any[], any];
  const total = Number(totalRows[0]?.cnt ?? 0);
  const [logs] = await pool.query(
    `SELECT pl.id, pl.member_id,
            COALESCE((SELECT a.game_name FROM accounts a WHERE a.member_id = pl.member_id AND a.is_main = 1 LIMIT 1), '알수없음') AS nickname,
            pl.points, pl.type, pl.games,
            pl.comment, pl.created_at,
            COALESCE((SELECT a2.game_name FROM users u JOIN accounts a2 ON a2.member_id = u.member_id AND a2.is_main = 1 WHERE u.id = pl.given_by LIMIT 1), u2.nickname) AS given_by_name
     FROM point_logs pl
     LEFT JOIN users u2 ON u2.id = pl.given_by
     ${whereClause}
     ORDER BY pl.created_at DESC LIMIT 50 OFFSET ?`,
    [...searchParam, offset]
  ) as [any[], any];
  return NextResponse.json({ logs, total });
}

// POST /api/points — 운영진 수동 포인트 지급 or 상점 구매
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (auth.session.role !== "admin" && auth.session.role !== "subadmin") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const memberId = Number(body.memberId);
  const points = Number(body.points);
  const comment = String(body.comment ?? "").trim().slice(0, 255);
  const type = String(body.type ?? "manual");

  if (!memberId || !comment) {
    return NextResponse.json({ error: "memberId, points, comment 필수" }, { status: 400 });
  }
  if (type !== "rookie_event" && !points) {
    return NextResponse.json({ error: "memberId, points, comment 필수" }, { status: 400 });
  }

  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query("SELECT id, total_points FROM members WHERE id = ?", [memberId]) as [any[], any];
  if (!rows[0]) return NextResponse.json({ error: "존재하지 않는 클랜원" }, { status: 404 });

  // 상점 구매: 포인트 차감 — 음수 방지
  if (type === "shop") {
    const current = rows[0].total_points ?? 0;
    if (current < points) return NextResponse.json({ error: `포인트 부족 (보유: ${current}P)` }, { status: 400 });
    await givePoints(pool, memberId, -points, "shop", 0, comment, auth.session.userId, null);
    return NextResponse.json({ ok: true });
  }

  // 수습 이벤트 참여: party_count=1, points=0으로 rookie_session 로그 추가
  if (type === "rookie_event") {
    await givePoints(pool, memberId, 0, "rookie_session", 0, comment, auth.session.userId, null, 1, null, null, null);
    return NextResponse.json({ ok: true });
  }

  await givePoints(pool, memberId, points, "manual", 0, comment, auth.session.userId, null);
  return NextResponse.json({ ok: true });
}

// DELETE /api/points?id=1 — 포인트 로그 취소 (운영진만)
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (auth.session.role !== "admin" && auth.session.role !== "subadmin") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "id 필수" }, { status: 400 });

  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query("SELECT member_id, points, type, ref_id FROM point_logs WHERE id = ?", [id]) as [any[], any];
  if (!rows[0]) return NextResponse.json({ error: "존재하지 않는 로그" }, { status: 404 });
  const log = rows[0];

  // 수습 동반 보너스 로그인 경우 rookie_bonus_log도 삭제
  if ((log.type === 'normal' || log.type === 'flex' || log.type === 'solo' || log.type === 'aram') && log.ref_id) {
    // 이 파티에서 수습이 있었는지 확인
    const [rookieRows] = await pool.query(
      `SELECT DISTINCT a.member_id FROM party_participant_history pph
       JOIN accounts a ON a.game_name = pph.nickname AND a.is_main = 1
       JOIN members m ON m.id = a.member_id AND m.position = '수습'
       WHERE pph.party_id = ?`,
      [log.ref_id]
    ) as [any[], any];
    for (const r of rookieRows) {
      await pool.query(
        `DELETE FROM rookie_bonus_log WHERE member_id = ? AND rookie_member_id = ?`,
        [log.member_id, r.member_id]
      );
    }
  }

  await pool.query("UPDATE members SET total_points = total_points - ? WHERE id = ?", [log.points, log.member_id]);
  await pool.query("DELETE FROM point_logs WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
