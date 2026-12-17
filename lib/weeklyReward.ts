// =============================================================
// 미니게임 주간 순위 보상
// - 기록 게임(에임 · 테트리스 · 사과 · 죽림고수 · 카드 · 사천성 · 틀린그림 · 길건너기 · 수박게임 · 블록블라스트 · 지뢰찾기)은 매주 월요일 0시에 순위가 새로 시작된다.
//   (순위 API의 period=week가 '이번 주 월요일 0시부터'라서 따로 지울 건 없다)
// - 그때 지난주 1 · 2 · 3등에게 포인트를 준다: WEEKLY_REWARD_POINTS (50 / 30 / 10P).
// - 같은 게임 · 같은 주 · 같은 등수는 한 번만 준다 (minigame_weekly_rewards의 UNIQUE 키).
// - 월요일 0시 1분(한국시간)에 스케줄러가 돌고, 서버를 켤 때도 놓친 주가 있으면 따라잡는다.
//   REWARD_FIRST_WEEK 이전 주는 주지 않는다 (기능이 생기기 전 기록에 소급해서 주지 않게).
// - 주 경계는 순위 API와 똑같이 DB의 CURDATE() 기준으로 잡는다.
// - 정산이 끝나면 지난 기록을 정리한다 (pruneOldRecords): 이번 주 이전 기록은
//   1인당 '역대 최고 기록' 한 줄만 남기고 지운다. 이번 주 기록은 주간 순위에 필요해서 그대로 둔다.
//   → 전체 순위 · 내 최고 기록은 그대로, DB에는 (사람 수 + 이번 주 판 수)만큼만 남는다.
// =============================================================

import type mysql from "mysql2/promise";
import { getPool, ensureSchema } from "@/lib/db";
import { SPOT_ENABLED } from "@/lib/spotShared";
import { WEEKLY_REWARD_GAMES, WEEKLY_REWARD_POINTS, type WeeklyGame, type WeeklyWinner } from "@/lib/weeklyRewardShared";

export * from "@/lib/weeklyRewardShared";

const REWARD_FIRST_WEEK = "2026-11-23"; // 이 주(월요일 시작)부터 보상 — 첫 지급은 11/30 월요일 0시 (11/23~11/29 순위)
const CATCH_UP_WEEKS = 4;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

type GameDef = { table: string; col: string; best: "MAX" | "MIN" };
const GAMES: Record<WeeklyGame, GameDef> = {
  aim: { table: "aim_records", col: "score", best: "MAX" },
  tetris: { table: "tetris_records", col: "time_ms", best: "MIN" },
  apple: { table: "apple_records", col: "score", best: "MAX" },
  bamboo: { table: "bamboo_records", col: "time_ms", best: "MAX" },
  memory: { table: "memory_records", col: "time_ms", best: "MIN" },
  sichuan: { table: "sichuan_records", col: "time_ms", best: "MIN" },
  spot: { table: "spot_records", col: "time_ms", best: "MIN" },
  crossy: { table: "crossy_records", col: "score", best: "MAX" },
  suika: { table: "suika_records", col: "score", best: "MAX" },
  blockblast: { table: "blockblast_records", col: "score", best: "MAX" },
  minesweeper: { table: "minesweeper_records", col: "time_ms", best: "MIN" },
};

const enabled = (game: WeeklyGame) => game !== "spot" || SPOT_ENABLED;

/** [start, end) 사이 1인 최고 기록 상위 3명. 같은 기록이면 먼저 낸 사람이 위 (순위 화면과 같은 기준). */
const loadTop3 = async (conn: mysql.PoolConnection, def: GameDef, start: string, end: string) => {
  const dir = def.best === "MAX" ? "DESC" : "ASC";
  const [rows] = await conn.query(
    `SELECT r.user_id, r.nickname, r.${def.col} AS v, r.created_at
     FROM ${def.table} r
     JOIN (SELECT user_id, ${def.best}(${def.col}) AS best FROM ${def.table}
           WHERE created_at >= ? AND created_at < ? GROUP BY user_id) b
       ON b.user_id = r.user_id AND b.best = r.${def.col}
     WHERE r.created_at >= ? AND r.created_at < ?
     ORDER BY r.${def.col} ${dir}, r.created_at ASC`,
    [start, end, start, end]
  ) as [any[], unknown];
  const seen = new Set<number>();
  const top: { userId: number; nickname: string; value: number }[] = [];
  for (const r of rows) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    top.push({ userId: r.user_id, nickname: r.nickname, value: Number(r.v) });
    if (top.length === WEEKLY_REWARD_POINTS.length) break;
  }
  return top;
};

/** 한 게임의 한 주를 정산. 이미 정산했으면(UNIQUE 충돌) 아무것도 바꾸지 않는다. */
const settleGameWeek = async (game: WeeklyGame, start: string, end: string) => {
  const def = GAMES[game];
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [[done]] = await conn.query(
      "SELECT COUNT(*) AS c FROM minigame_weekly_rewards WHERE game = ? AND week_start = ?", [game, start]
    ) as [any[], unknown];
    if (Number(done.c) > 0) { await conn.rollback(); return 0; }

    const top = await loadTop3(conn, def, start, end);
    if (!top.length) { await conn.rollback(); return 0; }
    const [users] = await conn.query(
      "SELECT id, member_id FROM users WHERE id IN (?)", [top.map(t => t.userId)]
    ) as [any[], unknown];
    const label = WEEKLY_REWARD_GAMES[game];

    for (const [i, t] of top.entries()) {
      const place = i + 1;
      const memberId: number | null = users.find(u => u.id === t.userId)?.member_id ?? null;
      const points = memberId ? WEEKLY_REWARD_POINTS[i] : 0; // 클랜원 명단과 연결 안 된 계정은 기록만 남긴다
      await conn.query(
        `INSERT INTO minigame_weekly_rewards (game, week_start, place, user_id, nickname, member_id, points, record_value)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [game, start, place, t.userId, t.nickname, memberId, points, t.value]
      );
      if (points > 0) {
        await conn.query("UPDATE members SET total_points = total_points + ? WHERE id = ?", [points, memberId]);
        await conn.query(
          "INSERT INTO point_logs (member_id, points, type, games, comment) VALUES (?, ?, 'minigame', 0, ?)",
          [memberId, points, `[${label}] ${start} 주간 ${place}등 보상`]
        );
      }
    }
    await conn.commit();
    return top.length;
  } catch (err) {
    await conn.rollback().catch(() => {});
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") return 0; // 다른 요청이 먼저 정산함
    throw err;
  } finally {
    conn.release();
  }
};

const PRUNE_BATCH = 5000; // 한 번에 지우는 줄 수 (테이블 잠금을 짧게)

/**
 * 이번 주 이전 기록 중 1인 역대 최고 기록(같으면 먼저 낸 것) 한 줄만 남기고 지운다.
 * 이번 주 기록은 건드리지 않는다. 지운 줄 수를 돌려준다.
 */
const pruneOldRecords = async (game: WeeklyGame) => {
  const def = GAMES[game];
  const pool = getPool();
  const [rows] = await pool.query(
    `SELECT r.id, r.user_id
     FROM ${def.table} r
     JOIN (SELECT user_id, ${def.best}(${def.col}) AS best FROM ${def.table} GROUP BY user_id) b
       ON b.user_id = r.user_id AND b.best = r.${def.col}
     ORDER BY r.user_id, r.created_at ASC, r.id ASC`
  ) as [any[], unknown];
  const keep = new Map<number, number>(); // user_id → 남길 id
  for (const r of rows) if (!keep.has(r.user_id)) keep.set(r.user_id, r.id);
  const keepIds = [...keep.values()];

  let deleted = 0;
  for (;;) {
    const [res] = await pool.query(
      `DELETE FROM ${def.table}
       WHERE created_at < DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)
         ${keepIds.length ? "AND id NOT IN (?)" : ""}
       LIMIT ${PRUNE_BATCH}`,
      keepIds.length ? [keepIds] : []
    ) as [mysql.ResultSetHeader, unknown];
    deleted += res.affectedRows;
    if (res.affectedRows < PRUNE_BATCH) break;
  }
  return deleted;
};

const g = globalThis as unknown as { _weeklyRewardTimer?: NodeJS.Timeout; _weeklyRewardRunning?: Promise<void> };

/** 끝난 주들 중 아직 안 준 보상을 모두 준다 (최근 CATCH_UP_WEEKS주, REWARD_FIRST_WEEK 이후만). */
export const settleWeeklyRewards = (): Promise<void> => {
  g._weeklyRewardRunning ??= (async () => {
    try {
      await ensureSchema();
      const [weeks] = await getPool().query(
        `SELECT DATE_FORMAT(DATE_SUB(ws, INTERVAL n * 7 DAY), '%Y-%m-%d') AS s,
                DATE_FORMAT(DATE_SUB(ws, INTERVAL (n - 1) * 7 DAY), '%Y-%m-%d') AS e
         FROM (SELECT DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY) AS ws) w
         JOIN (${Array.from({ length: CATCH_UP_WEEKS }, (_, i) => `SELECT ${i + 1} AS n`).join(" UNION ALL ")}) k
         ORDER BY n DESC`
      ) as [any[], unknown];
      const failed = new Set<WeeklyGame>();
      for (const { s, e } of weeks) {
        if (s < REWARD_FIRST_WEEK) continue;
        for (const game of Object.keys(GAMES) as WeeklyGame[]) {
          if (!enabled(game)) continue;
          const n = await settleGameWeek(game, s, e).catch(err => {
            console.error(`[주간 보상] ${game} ${s} 정산 실패`, err);
            failed.add(game);
            return 0;
          });
          if (n) console.log(`[주간 보상] ${WEEKLY_REWARD_GAMES[game]} ${s} 주 ${n}명 지급`);
        }
      }
      // 정산이 끝난 게임만 지난 기록 정리 (실패한 게임은 다음 정산 때 다시 시도해야 하니 남겨 둔다)
      for (const game of Object.keys(GAMES) as WeeklyGame[]) {
        if (failed.has(game)) continue;
        const n = await pruneOldRecords(game).catch(err => {
          console.error(`[기록 정리] ${game} 실패`, err);
          return 0;
        });
        if (n) console.log(`[기록 정리] ${WEEKLY_REWARD_GAMES[game]} 지난 기록 ${n}줄 삭제 (1인 최고 기록만 남김)`);
      }
    } finally {
      g._weeklyRewardRunning = undefined;
    }
  })();
  return g._weeklyRewardRunning;
};

/** 가장 최근에 정산한 주의 1~3등 (순위 화면의 '지난주 수상자') */
export const loadLastWinners = async (game: WeeklyGame): Promise<{ weekStart: string; winners: WeeklyWinner[] } | null> => {
  await ensureSchema();
  const [rows] = await getPool().query(
    `SELECT DATE_FORMAT(week_start, '%Y-%m-%d') AS ws, place, user_id, nickname, points
     FROM minigame_weekly_rewards
     WHERE game = ? AND week_start = (SELECT MAX(week_start) FROM minigame_weekly_rewards WHERE game = ?)
     ORDER BY place`,
    [game, game]
  ) as [any[], unknown];
  if (!rows.length) return null;
  return {
    weekStart: rows[0].ws,
    winners: rows.map(r => ({ place: r.place, userId: r.user_id, nickname: r.nickname, points: r.points })),
  };
};

// 다음 한국시간 월요일 0시 1분까지 남은 ms (서버 PC 시간대와 무관)
const msUntilNextMondayKst = () => {
  const kstNow = new Date(Date.now() + KST_OFFSET_MS);
  const target = new Date(kstNow);
  target.setUTCHours(0, 1, 0, 0);
  const daysAhead = (8 - target.getUTCDay()) % 7; // 0 = 일요일 → 월요일(1)까지
  target.setUTCDate(target.getUTCDate() + daysAhead);
  if (target.getTime() <= kstNow.getTime()) target.setUTCDate(target.getUTCDate() + 7);
  return target.getTime() - kstNow.getTime();
};

/** instrumentation.ts에서 서버 시작 시 한 번 호출 */
export const startWeeklyRewardScheduler = () => {
  if (g._weeklyRewardTimer) return;
  settleWeeklyRewards().catch(err => console.error("[주간 보상] 시작 시 정산 실패", err));
  const scheduleNext = () => {
    const wait = msUntilNextMondayKst();
    const at = new Date(Date.now() + wait + KST_OFFSET_MS).toISOString().replace("T", " ").slice(0, 16);
    console.log(`[주간 보상] 다음 정산: ${at} (한국시간)`);
    g._weeklyRewardTimer = setTimeout(async () => {
      await settleWeeklyRewards().catch(err => console.error("[주간 보상] 정산 실패", err));
      scheduleNext();
    }, wait);
  };
  scheduleNext();
};
