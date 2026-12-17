// =============================================================
// 경품뽑기 서버 로직 (DB)
// - 판을 만들 때 400칸 중 경품 자리를 정해 저장해 두고, 화면에는 '이미 뽑힌 칸'만 알려준다.
// - 뽑기는 한 트랜잭션: 칸 잠금 → 포인트 차감(LOTTERY_COST, 모자라면 취소) → 결과 기록 → 경품 지급
//   · 3 · 4등: 포인트 바로 지급 (point_logs type 'lottery')
//   · 5등: gacha_coupons 에 쿠폰 한 장 저장
//   · 1 · 2등: lottery_wins 에 pending 으로 남기고 운영진이 전달 후 '전달 완료'
// =============================================================

import { randomInt } from "crypto";
import type mysql from "mysql2/promise";
import { getPool } from "./db";
import {
  LOTTERY_CELLS, LOTTERY_COST, LOTTERY_PRIZES, prizeOf,
  type LotteryPrizeRank, type LotteryState,
} from "./lotteryShared";

export class LotteryError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** 새 판: 경품 자리를 무작위로 정해 400칸을 만든다 */
const createBoard = async (conn: mysql.PoolConnection, createdBy: number | null) => {
  const [res] = await conn.query("INSERT INTO lottery_boards (status, created_by) VALUES ('open', ?)", [createdBy]) as [any, unknown];
  const boardId: number = res.insertId;
  const prizes = Array<number>(LOTTERY_CELLS).fill(0);
  const spots = Array.from({ length: LOTTERY_CELLS }, (_, i) => i);
  for (let i = spots.length - 1; i > 0; i--) { const j = randomInt(i + 1); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  let k = 0;
  for (const p of LOTTERY_PRIZES) for (let n = 0; n < p.count; n++) prizes[spots[k++]] = p.rank;
  const values = prizes.map((prize, idx) => [boardId, idx, prize]);
  await conn.query("INSERT INTO lottery_cells (board_id, idx, prize) VALUES ?", [values]);
  return boardId;
};

/** 지금 판 (없으면 만든다). 다 뽑힌 판도 운영진이 새 판을 열기 전까지는 지금 판이다. */
const currentBoardId = async (): Promise<number> => {
  const pool = getPool();
  const [rows] = await pool.query("SELECT id FROM lottery_boards ORDER BY id DESC LIMIT 1") as [any[], unknown];
  if (rows[0]) return rows[0].id;
  const conn = await pool.getConnection();
  let locked = false;
  try {
    // 동시에 두 명이 처음 들어와도 판이 하나만 생기게
    await conn.query("SELECT GET_LOCK('lottery_first_board', 5)");
    locked = true;
    await conn.beginTransaction();
    const [again] = await conn.query("SELECT id FROM lottery_boards ORDER BY id DESC LIMIT 1") as [any[], unknown];
    const id = again[0]?.id ?? await createBoard(conn, null);
    await conn.commit();
    return id;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    if (locked) await conn.query("SELECT RELEASE_LOCK('lottery_first_board')").catch(() => {});
    conn.release();
  }
};

export const loadLotteryState = async (userId: number, isAdmin: boolean): Promise<LotteryState> => {
  const pool = getPool();
  const boardId = await currentBoardId();
  const [[board]] = await pool.query("SELECT id, status FROM lottery_boards WHERE id = ?", [boardId]) as [any[], unknown];
  const [[no]] = await pool.query("SELECT COUNT(*) AS n FROM lottery_boards WHERE id <= ?", [boardId]) as [any[], unknown];
  const [cells] = await pool.query(
    "SELECT idx, prize, nickname FROM lottery_cells WHERE board_id = ? AND user_id IS NOT NULL", [boardId]
  ) as [any[], unknown];
  const remaining = Object.fromEntries(LOTTERY_PRIZES.map(p => [p.rank, p.count])) as Record<LotteryPrizeRank, number>;
  for (const c of cells) if (c.prize > 0) remaining[c.prize as LotteryPrizeRank]--;

  const [[me]] = await pool.query(
    `SELECT u.member_id, m.total_points FROM users u LEFT JOIN members m ON m.id = u.member_id WHERE u.id = ?`, [userId]
  ) as [any[], unknown];
  const [[gacha]] = await pool.query(
    "SELECT COUNT(*) AS n FROM gacha_coupons WHERE user_id = ? AND used_at IS NULL", [userId]
  ) as [any[], unknown];
  const [myWins] = await pool.query(
    "SELECT id, prize, status, created_at FROM lottery_wins WHERE user_id = ? ORDER BY id DESC LIMIT 20", [userId]
  ) as [any[], unknown];
  const [recent] = await pool.query(
    "SELECT id, prize, nickname, status, created_at FROM lottery_wins ORDER BY id DESC LIMIT 12"
  ) as [any[], unknown];

  const state: LotteryState = {
    boardId,
    boardNo: Number(no?.n ?? 1),
    closed: board?.status === "closed" || cells.length >= LOTTERY_CELLS,
    drawn: cells.map(c => [c.idx, c.prize, c.nickname ?? ""] as [number, number, string]),
    remaining,
    me: {
      points: me?.member_id ? Number(me.total_points ?? 0) : null,
      gacha: Number(gacha?.n ?? 0),
      wins: myWins.map(w => ({ id: w.id, rank: w.prize, status: w.status, createdAt: w.created_at })),
    },
    recent: recent.map(w => ({ id: w.id, rank: w.prize, nickname: w.nickname, status: w.status, createdAt: w.created_at })),
  };
  if (isAdmin) {
    const [pending] = await pool.query(
      "SELECT id, prize, nickname, created_at FROM lottery_wins WHERE status = 'pending' ORDER BY id"
    ) as [any[], unknown];
    state.pending = pending.map(w => ({ id: w.id, rank: w.prize, nickname: w.nickname, createdAt: w.created_at }));
  }
  return state;
};

/** 한 칸 뽑기. 결과 등수(0 = 꽝)를 돌려준다. */
export const drawLottery = async (userId: number, nickname: string, boardId: number, idx: number): Promise<number> => {
  if (!Number.isInteger(idx) || idx < 0 || idx >= LOTTERY_CELLS) throw new LotteryError("잘못된 칸이에요.");
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[board]] = await conn.query("SELECT id, status FROM lottery_boards WHERE id = ? FOR UPDATE", [boardId]) as [any[], unknown];
    const [[latest]] = await conn.query("SELECT MAX(id) AS id FROM lottery_boards") as [any[], unknown];
    if (!board || board.id !== latest?.id) throw new LotteryError("새 판이 열렸어요. 화면을 새로 불러올게요.", 409);
    if (board.status !== "open") throw new LotteryError("이 판은 끝났어요.", 409);

    const [[cell]] = await conn.query(
      "SELECT prize, user_id FROM lottery_cells WHERE board_id = ? AND idx = ? FOR UPDATE", [boardId, idx]
    ) as [any[], unknown];
    if (!cell) throw new LotteryError("잘못된 칸이에요.");
    if (cell.user_id) throw new LotteryError("이미 뽑힌 칸이에요.", 409);

    const [[u]] = await conn.query("SELECT member_id FROM users WHERE id = ? FOR UPDATE", [userId]) as [any[], unknown];
    const memberId: number | null = u?.member_id ?? null;
    if (!memberId) throw new LotteryError("클랜원 명단과 연동된 계정만 포인트로 뽑을 수 있어요. 운영진에게 연동을 요청해 주세요.");

    // 포인트가 모자라면 차감되지 않는다 (동시에 눌러도 마이너스가 되지 않게 조건부 UPDATE)
    const [upd] = await conn.query(
      "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
      [LOTTERY_COST, memberId, LOTTERY_COST]
    ) as [any, unknown];
    if (!upd.affectedRows) throw new LotteryError(`포인트가 부족해요. (한 번에 ${LOTTERY_COST}P)`);
    await conn.query(
      "INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'lottery', 0, ?, ?)",
      [memberId, -LOTTERY_COST, `[경품뽑기] ${idx + 1}번 칸 뽑기`, userId]
    );
    await conn.query(
      "UPDATE lottery_cells SET user_id = ?, nickname = ?, drawn_at = NOW() WHERE board_id = ? AND idx = ?",
      [userId, nickname, boardId, idx]
    );

    const prize = prizeOf(cell.prize);
    if (prize) {
      const [win] = await conn.query(
        "INSERT INTO lottery_wins (board_id, idx, user_id, member_id, nickname, prize, status, done_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [boardId, idx, userId, memberId, nickname, prize.rank, prize.reward === "manual" ? "pending" : "done", prize.reward === "manual" ? null : new Date()]
      ) as [any, unknown];
      if (prize.reward === "points" && prize.points) {
        await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [prize.points, memberId]);
        await conn.query(
          "INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'lottery', 0, ?, ?)",
          [memberId, prize.points, `[경품뽑기] ${prize.rank}등 당첨`, userId]
        );
      }
      if (prize.reward === "gacha") {
        await conn.query(
          "INSERT INTO gacha_coupons (user_id, member_id, source, ref_id) VALUES (?, ?, 'lottery', ?)",
          [userId, memberId, win.insertId]
        );
      }
    }

    // 마지막 칸이면 판을 닫는다
    const [[left]] = await conn.query(
      "SELECT COUNT(*) AS n FROM lottery_cells WHERE board_id = ? AND user_id IS NULL", [boardId]
    ) as [any[], unknown];
    if (Number(left?.n) === 0) await conn.query("UPDATE lottery_boards SET status = 'closed', closed_at = NOW() WHERE id = ?", [boardId]);

    await conn.commit();
    return cell.prize;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

/** 운영진: 지금 판을 닫고 새 판 */
export const resetLottery = async (adminId: number) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await conn.query("UPDATE lottery_boards SET status = 'closed', closed_at = COALESCE(closed_at, NOW()) WHERE status = 'open'");
    await createBoard(conn, adminId);
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

/** 운영진: 1 · 2등 경품 전달 완료 */
export const markLotteryDelivered = async (adminId: number, winId: number) => {
  const [res] = await getPool().query(
    "UPDATE lottery_wins SET status = 'done', done_at = NOW(), done_by = ? WHERE id = ? AND status = 'pending'",
    [adminId, winId]
  ) as [any, unknown];
  if (!res.affectedRows) throw new LotteryError("이미 처리됐거나 없는 당첨이에요.", 404);
};
