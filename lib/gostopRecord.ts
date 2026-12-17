// =============================================================
// 고스톱 온라인: 포인트 조회 · 정산 (DB)
// - 판돈을 미리 빼 두지 않는다. 판이 끝나면 진 사람 → 이긴 사람으로 '점수 × 점당 포인트'를 한 번에 옮긴다.
//   진 사람 포인트가 모자라면 가진 만큼만 옮긴다 (마이너스가 되지 않게).
// - 서버가 판 중간에 꺼지면 아무 것도 옮기지 않는다 (미리 뺀 돈이 없어서 돌려줄 것도 없다).
// - point_logs.type = 'gostop'
// =============================================================

import { getPool, ensureSchema } from "@/lib/db";

type Player = { userId: number; nickname: string };

/** users.id → 클랜원 포인트 (클랜원 명단과 연결 안 됐으면 null) */
export const loadPoints = async (userIds: number[]): Promise<Map<number, number | null>> => {
  const out = new Map<number, number | null>(userIds.map(id => [id, null]));
  if (!userIds.length) return out;
  await ensureSchema();
  const [rows] = await getPool().query(
    `SELECT u.id, m.total_points FROM users u LEFT JOIN members m ON m.id = u.member_id WHERE u.id IN (?)`,
    [userIds]
  ) as [any[], unknown];
  for (const r of rows) out.set(r.id, r.total_points === null || r.total_points === undefined ? null : Number(r.total_points));
  return out;
};

/** 진 사람 → 이긴 사람 포인트 옮기기. 실제로 옮긴 포인트를 돌려준다. */
export const transferPoints = async (loser: Player, winner: Player, amount: number, detail: string): Promise<number> => {
  if (amount <= 0) return 0;
  await ensureSchema();
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT u.id, u.member_id, m.total_points FROM users u JOIN members m ON m.id = u.member_id
       WHERE u.id IN (?, ?) FOR UPDATE`,
      [loser.userId, winner.userId]
    ) as [any[], unknown];
    const l = rows.find(r => r.id === loser.userId);
    const w = rows.find(r => r.id === winner.userId);
    if (!l || !w) { await conn.rollback(); return 0; }
    const paid = Math.min(amount, Math.max(0, Number(l.total_points)));
    if (paid <= 0) { await conn.rollback(); return 0; }
    await conn.query("UPDATE members SET total_points = total_points - ? WHERE id = ?", [paid, l.member_id]);
    await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [paid, w.member_id]);
    const log = (memberId: number, pts: number, comment: string) => conn.query(
      "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'gostop', 0, ?)",
      [memberId, pts, comment.slice(0, 250)]
    );
    await log(l.member_id, -paid, `[고스톱] 패배 vs ${winner.nickname} · ${detail}`);
    await log(w.member_id, paid, `[고스톱] 승리 vs ${loser.nickname} · ${detail}`);
    await conn.commit();
    return paid;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};
