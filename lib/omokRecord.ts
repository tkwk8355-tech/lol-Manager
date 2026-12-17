// =============================================================
// 오목: 대국 기록 · 판돈 정산 · 순위 (DB)
// - 대국을 시작할 때 omok_games에 한 줄(status 'playing')을 만들고, 판돈이 있으면 두 사람에게서 똑같이 뺀다.
// - 대국이 끝나면 정산: 이긴 사람이 판돈 합계(2배)를 받고, 무승부면 각자 돌려받는다.
// - 정산은 'playing'인 줄만 한 번 바꾼다(UPDATE ... WHERE status='playing'). 두 번 불려도 두 번 주지 않는다.
// - 방은 서버 메모리에 있어서 재시작하면 사라진다. 그때 남은 'playing' 판은 다음 요청 때 취소하고 판돈을 돌려준다.
// =============================================================

import crypto from "crypto";
import type mysql from "mysql2/promise";
import { getPool, ensureSchema } from "@/lib/db";
import {
  BLACK, OMOK_RANK_MIN_GAMES, OmokGameError,
  type Color, type OmokEndReason, type OmokRankRow,
} from "@/lib/omokShared";

type Player = { userId: number; nickname: string };

// 서버 프로세스마다 다른 값. 개발 중 핫 리로드에도 유지되도록 globalThis에 둔다.
const g = globalThis as unknown as { __omokServerToken?: string; __omokOrphanSweep?: Promise<void> };
const serverToken = (g.__omokServerToken ??= crypto.randomBytes(12).toString("hex"));

const weekStartSql = "DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)"; // 이번 주 월요일 0시

const refund = async (conn: mysql.PoolConnection, memberId: number | null, bet: number, comment: string) => {
  if (!memberId || bet <= 0) return;
  await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [bet, memberId]);
  await conn.query(
    "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'omok', 0, ?)",
    [memberId, bet, comment]
  );
};

/** 'playing'인 판을 취소하고 판돈을 돌려준다. 이미 끝났거나 취소된 판이면 아무것도 안 한다. */
const voidGameInTx = async (conn: mysql.PoolConnection, gameId: number, why: string) => {
  const [[row]] = await conn.query("SELECT * FROM omok_games WHERE id = ? FOR UPDATE", [gameId]) as [any[], unknown];
  if (!row || row.status !== "playing") return;
  await conn.query("UPDATE omok_games SET status = 'void', ended_at = NOW() WHERE id = ?", [gameId]);
  await refund(conn, row.black_member_id, row.bet, `[오목] 판돈 반환 (${why})`);
  await refund(conn, row.white_member_id, row.bet, `[오목] 판돈 반환 (${why})`);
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
const ensureOmokReady = async () => {
  await ensureSchema();
  g.__omokOrphanSweep ??= (async () => {
    const [rows] = await getPool().query(
      "SELECT id FROM omok_games WHERE status = 'playing' AND server_token <> ?", [serverToken]
    ) as [any[], unknown];
    for (const r of rows) {
      await withTx(conn => voidGameInTx(conn, r.id, "서버 재시작으로 대국 취소")).catch(err =>
        console.error("[omok] 남은 판 정리 실패", r.id, err));
    }
  })().catch(err => {
    g.__omokOrphanSweep = undefined; // 다음 요청에서 다시 시도
    throw err;
  });
  await g.__omokOrphanSweep;
};

/**
 * 대국 시작: 기록 줄을 만들고 판돈을 뺀다. 한 사람이라도 못 내면 아무것도 바꾸지 않고 오류.
 * 돌려주는 값은 omok_games.id
 */
export const openOmokGame = async (black: Player, white: Player, bet: number): Promise<number> => {
  await ensureOmokReady();
  return withTx(async conn => {
    const [users] = await conn.query(
      "SELECT id, member_id FROM users WHERE id IN (?, ?)", [black.userId, white.userId]
    ) as [any[], unknown];
    const memberOf = (uid: number): number | null => users.find(u => u.id === uid)?.member_id ?? null;
    const blackMember = memberOf(black.userId);
    const whiteMember = memberOf(white.userId);

    if (bet > 0) {
      for (const [p, memberId, opp] of [[black, blackMember, white], [white, whiteMember, black]] as const) {
        if (!memberId) throw new OmokGameError(`${p.nickname}님은 클랜원 정보와 연결되지 않아 포인트를 걸 수 없어요.`, 409);
        const [res] = await conn.query(
          "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
          [bet, memberId, bet]
        ) as [mysql.ResultSetHeader, unknown];
        if (res.affectedRows === 0) throw new OmokGameError(`${p.nickname}님 포인트가 부족해요. (${bet}P 필요)`, 409);
        await conn.query(
          "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'omok', 0, ?)",
          [memberId, -bet, `[오목] 판돈 ${bet}P 걸기 (vs ${opp.nickname})`]
        );
      }
    }

    const [ins] = await conn.query(
      `INSERT INTO omok_games
         (black_user_id, black_nickname, black_member_id, white_user_id, white_nickname, white_member_id, bet, server_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [black.userId, black.nickname, blackMember, white.userId, white.nickname, whiteMember, bet, serverToken]
    ) as [mysql.ResultSetHeader, unknown];
    return ins.insertId;
  });
};

/** 대국 끝: 결과를 저장하고 판돈을 정산한다. winner가 null이면 무승부. */
export const settleOmokGame = async (gameId: number, winner: Color | null, reason: OmokEndReason, moveCount: number) => {
  await ensureOmokReady();
  await withTx(async conn => {
    const [[row]] = await conn.query("SELECT * FROM omok_games WHERE id = ? FOR UPDATE", [gameId]) as [any[], unknown];
    if (!row || row.status !== "playing") return;
    await conn.query(
      "UPDATE omok_games SET status = 'done', winner_color = ?, end_reason = ?, move_count = ?, ended_at = NOW() WHERE id = ?",
      [winner, reason, moveCount, gameId]
    );
    if (row.bet <= 0) return;
    if (winner === null) {
      await refund(conn, row.black_member_id, row.bet, "[오목] 무승부 · 판돈 반환");
      await refund(conn, row.white_member_id, row.bet, "[오목] 무승부 · 판돈 반환");
      return;
    }
    const isBlack = winner === BLACK;
    const winnerMember = isBlack ? row.black_member_id : row.white_member_id;
    const loserName = isBlack ? row.white_nickname : row.black_nickname;
    const pot = row.bet * 2;
    await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [pot, winnerMember]);
    await conn.query(
      "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'omok', 0, ?)",
      [winnerMember, pot, `[오목] 승리 · 판돈 ${row.bet}P×2 (vs ${loserName})`]
    );
  });
};

/** 시작 직후 자리가 바뀐 경우 등: 판을 취소하고 판돈을 돌려준다. */
export const voidOmokGame = async (gameId: number, why: string) => {
  await ensureOmokReady();
  await withTx(conn => voidGameInTx(conn, gameId, why));
};

/** 1인 1줄 전적. 순위는 승률 → 승수 → 판수 순. 최소 판수를 못 채운 사람은 rank 없음. */
export const loadOmokRanking = async (period: "week" | "all") => {
  await ensureOmokReady();
  const where = period === "week" ? `AND ended_at >= ${weekStartSql}` : "";
  const [rows] = await getPool().query(
    `SELECT t.user_id, COALESCE(u.nickname, MAX(t.nickname)) AS nickname,
            SUM(t.win) AS wins, SUM(t.loss) AS losses, SUM(t.draw) AS draws
     FROM (
       SELECT black_user_id AS user_id, black_nickname AS nickname,
              winner_color = 1 AS win, winner_color = 2 AS loss, winner_color IS NULL AS draw
       FROM omok_games WHERE status = 'done' ${where}
       UNION ALL
       SELECT white_user_id, white_nickname,
              winner_color = 2, winner_color = 1, winner_color IS NULL
       FROM omok_games WHERE status = 'done' ${where}
     ) t
     LEFT JOIN users u ON u.id = t.user_id
     GROUP BY t.user_id, u.nickname`
  ) as [any[], unknown];

  const all: OmokRankRow[] = rows.map(r => {
    const wins = Number(r.wins), losses = Number(r.losses), draws = Number(r.draws);
    const games = wins + losses + draws;
    return {
      userId: r.user_id, nickname: r.nickname, wins, losses, draws, games,
      winRate: games ? Math.round((wins / games) * 1000) / 10 : 0,
    };
  });
  const minGames = OMOK_RANK_MIN_GAMES[period];
  const ranked = all
    .filter(r => r.games >= minGames)
    .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins || b.games - a.games);
  return { all, ranked, minGames };
};
