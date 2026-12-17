// =============================================================
// 장기: 대국 기록 · 판돈 정산 · 순위 (DB) — omokRecord.ts와 같은 방식
// - 대국을 시작할 때 janggi_games에 한 줄(status 'playing')을 만들고, 판돈이 있으면 두 사람에게서 똑같이 뺀다.
// - 대국이 끝나면 정산: 이긴 사람이 판돈 합계(2배)를 받고, 무승부면 각자 돌려받는다.
// - 정산은 'playing'인 줄만 한 번 바꾼다(UPDATE ... WHERE status='playing'). 두 번 불려도 두 번 주지 않는다.
// - 방은 서버 메모리에 있어서 재시작하면 사라진다. 그때 남은 'playing' 판은 다음 요청 때 취소하고 판돈을 돌려준다.
// =============================================================

import crypto from "crypto";
import type mysql from "mysql2/promise";
import { getPool, ensureSchema } from "@/lib/db";
import {
  CHO, HAN, JANGGI_RANK_MIN_GAMES, JanggiGameError,
  type Formation, type JanggiEndReason, type JanggiRankRow, type Side,
} from "@/lib/janggiShared";

type Player = { userId: number; nickname: string };

// 서버 프로세스마다 다른 값. 개발 중 핫 리로드에도 유지되도록 globalThis에 둔다.
const g = globalThis as unknown as { __janggiServerToken?: string; __janggiOrphanSweep?: Promise<void> };
const serverToken = (g.__janggiServerToken ??= crypto.randomBytes(12).toString("hex"));

const weekStartSql = "DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)"; // 이번 주 월요일 0시

const refund = async (conn: mysql.PoolConnection, memberId: number | null, bet: number, comment: string) => {
  if (!memberId || bet <= 0) return;
  await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [bet, memberId]);
  await conn.query(
    "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'janggi', 0, ?)",
    [memberId, bet, comment]
  );
};

/** 'playing'인 판을 취소하고 판돈을 돌려준다. 이미 끝났거나 취소된 판이면 아무것도 안 한다. */
const voidGameInTx = async (conn: mysql.PoolConnection, gameId: number, why: string) => {
  const [[row]] = await conn.query("SELECT * FROM janggi_games WHERE id = ? FOR UPDATE", [gameId]) as [any[], unknown];
  if (!row || row.status !== "playing") return;
  await conn.query("UPDATE janggi_games SET status = 'void', ended_at = NOW() WHERE id = ?", [gameId]);
  await refund(conn, row.cho_member_id, row.bet, `[장기] 판돈 반환 (${why})`);
  await refund(conn, row.han_member_id, row.bet, `[장기] 판돈 반환 (${why})`);
};

const withTx = async <T>(fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

/** 스키마 준비 + (프로세스당 한 번) 이전 서버가 남긴 진행 중 판 정리 */
const ensureJanggiReady = async () => {
  await ensureSchema();
  g.__janggiOrphanSweep ??= (async () => {
    const [rows] = await getPool().query(
      "SELECT id FROM janggi_games WHERE status = 'playing' AND server_token <> ?", [serverToken]
    ) as [any[], unknown];
    for (const r of rows) {
      await withTx(conn => voidGameInTx(conn, r.id, "서버 재시작으로 대국 취소")).catch(err =>
        console.error("[janggi] 남은 판 정리 실패", r.id, err));
    }
  })().catch(err => {
    g.__janggiOrphanSweep = undefined; // 다음 요청에서 다시 시도
    throw err;
  });
  await g.__janggiOrphanSweep;
};

/**
 * 대국 시작: 기록 줄을 만들고 판돈을 뺀다. 한 사람이라도 못 내면 아무것도 바꾸지 않고 오류.
 * 돌려주는 값은 janggi_games.id
 */
export const openJanggiGame = async (cho: Player, han: Player, bet: number): Promise<number> => {
  await ensureJanggiReady();
  return withTx(async conn => {
    const [users] = await conn.query(
      "SELECT id, member_id FROM users WHERE id IN (?, ?)", [cho.userId, han.userId]
    ) as [any[], unknown];
    const memberOf = (uid: number): number | null => users.find(u => u.id === uid)?.member_id ?? null;
    const choMember = memberOf(cho.userId);
    const hanMember = memberOf(han.userId);

    if (bet > 0) {
      for (const [p, memberId, opp] of [[cho, choMember, han], [han, hanMember, cho]] as const) {
        if (!memberId) throw new JanggiGameError(`${p.nickname}님은 클랜원 정보와 연결되지 않아 포인트를 걸 수 없어요.`, 409);
        const [res] = await conn.query(
          "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
          [bet, memberId, bet]
        ) as [mysql.ResultSetHeader, unknown];
        if (res.affectedRows === 0) throw new JanggiGameError(`${p.nickname}님 포인트가 부족해요. (${bet}P 필요)`, 409);
        await conn.query(
          "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'janggi', 0, ?)",
          [memberId, -bet, `[장기] 판돈 ${bet}P 걸기 (vs ${opp.nickname})`]
        );
      }
    }

    const [ins] = await conn.query(
      `INSERT INTO janggi_games
         (cho_user_id, cho_nickname, cho_member_id, han_user_id, han_nickname, han_member_id, bet, server_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [cho.userId, cho.nickname, choMember, han.userId, han.nickname, hanMember, bet, serverToken]
    ) as [mysql.ResultSetHeader, unknown];
    return ins.insertId;
  });
};

/** 대국 끝: 결과를 저장하고 판돈을 정산한다. winner가 null이면 무승부. */
export const settleJanggiGame = async (
  gameId: number, winner: Side | null, reason: JanggiEndReason, moveCount: number, formations: Record<Side, Formation | null>,
) => {
  await ensureJanggiReady();
  await withTx(async conn => {
    const [[row]] = await conn.query("SELECT * FROM janggi_games WHERE id = ? FOR UPDATE", [gameId]) as [any[], unknown];
    if (!row || row.status !== "playing") return;
    await conn.query(
      "UPDATE janggi_games SET status = 'done', winner_side = ?, end_reason = ?, move_count = ?, cho_formation = ?, han_formation = ?, ended_at = NOW() WHERE id = ?",
      [winner, reason, moveCount, formations[CHO], formations[HAN], gameId]
    );
    if (row.bet <= 0) return;
    if (winner === null) {
      await refund(conn, row.cho_member_id, row.bet, "[장기] 무승부 · 판돈 반환");
      await refund(conn, row.han_member_id, row.bet, "[장기] 무승부 · 판돈 반환");
      return;
    }
    const isCho = winner === CHO;
    const winnerMember = isCho ? row.cho_member_id : row.han_member_id;
    const loserName = isCho ? row.han_nickname : row.cho_nickname;
    const pot = row.bet * 2;
    await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [pot, winnerMember]);
    await conn.query(
      "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'janggi', 0, ?)",
      [winnerMember, pot, `[장기] 승리 · 판돈 ${row.bet}P×2 (vs ${loserName})`]
    );
  });
};

/** 시작 직후 자리가 바뀐 경우 등: 판을 취소하고 판돈을 돌려준다. */
export const voidJanggiGame = async (gameId: number, why: string) => {
  await ensureJanggiReady();
  await withTx(conn => voidGameInTx(conn, gameId, why));
};

/** 1인 1줄 전적. 순위는 승률 → 승수 → 판수 순. 최소 판수를 못 채운 사람은 rank 없음. */
export const loadJanggiRanking = async (period: "week" | "all") => {
  await ensureJanggiReady();
  const where = period === "week" ? `AND ended_at >= ${weekStartSql}` : "";
  const [rows] = await getPool().query(
    `SELECT t.user_id, COALESCE(u.nickname, MAX(t.nickname)) AS nickname,
            SUM(t.win) AS wins, SUM(t.loss) AS losses, SUM(t.draw) AS draws
     FROM (
       SELECT cho_user_id AS user_id, cho_nickname AS nickname,
              winner_side = 1 AS win, winner_side = 2 AS loss, winner_side IS NULL AS draw
       FROM janggi_games WHERE status = 'done' ${where}
       UNION ALL
       SELECT han_user_id, han_nickname,
              winner_side = 2, winner_side = 1, winner_side IS NULL
       FROM janggi_games WHERE status = 'done' ${where}
     ) t
     LEFT JOIN users u ON u.id = t.user_id
     GROUP BY t.user_id, u.nickname`
  ) as [any[], unknown];

  const all: JanggiRankRow[] = rows.map(r => {
    const wins = Number(r.wins), losses = Number(r.losses), draws = Number(r.draws);
    const games = wins + losses + draws;
    return {
      userId: r.user_id, nickname: r.nickname, wins, losses, draws, games,
      winRate: games ? Math.round((wins / games) * 1000) / 10 : 0,
    };
  });
  const minGames = JANGGI_RANK_MIN_GAMES[period];
  const ranked = all
    .filter(r => r.games >= minGames)
    .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins || b.games - a.games);
  return { all, ranked, minGames };
};
