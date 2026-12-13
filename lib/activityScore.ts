// =============================================================
// 활동 점수 계산 (서버 전용). 규칙 · 등급표는 lib/activityTier.ts
// - point_logs 의 플러스 적립 중 경기 참여(파티 · 내전) · 외전(사유에 '외전'인 수동 지급) · 생일 보너스를 더하고, 운영진 조정(activity_adjust_logs)을 더한다.
// - 파티 판수는 종류별(칼바람 · 일반 · 자유랭크 · 솔로랭크) games 합계(미달 누적 기록 포함), 내전 횟수는 끝난 내전 참여 수.
// - 증바람 파티는 point_logs 에 'aram' 으로 남아서 칼바람에 같이 들어간다.
// =============================================================

import type mysql from "mysql2/promise";
import { ACTIVITY_EXTRA_TYPES, ACTIVITY_MANUAL_KEYWORDS, ACTIVITY_POINT_TYPES, type ActivityEarnLog, type ActivityRow } from "./activityTier";

const ph = (n: number) => Array(n).fill("?").join(", ");

/** 탈퇴 · 블랙을 뺀 클랜원 모두의 활동 점수 (점수 높은 순). totalPoints(보유 포인트)는 포인트 현황용 — 활동티어 화면엔 안 보냄 */
export async function listActivity(pool: mysql.Pool): Promise<(ActivityRow & { totalPoints: number })[]> {
  const [rows] = (await pool.query(
    `SELECT m.id, m.total_points,
            COALESCE((SELECT a.game_name FROM accounts a WHERE a.member_id = m.id AND a.is_main = 1 LIMIT 1), m.nickname) AS nickname,
            COALESCE(e.game_pts, 0) AS game_pts, COALESCE(e.bonus_pts, 0) AS bonus_pts,
            COALESCE(e.aram_games, 0) AS aram_games, COALESCE(e.normal_games, 0) AS normal_games,
            COALESCE(e.flex_games, 0) AS flex_games, COALESCE(e.solo_games, 0) AS solo_games,
            COALESCE(adj.total, 0) AS adjust,
            (SELECT COUNT(*) FROM scrim_participants sp JOIN scrim_matches sm ON sm.id = sp.match_id AND sm.status = 'done'
              WHERE sp.member_id = m.id) AS scrim_games
     FROM members m
     LEFT JOIN (
       SELECT member_id,
              SUM(CASE WHEN points > 0 AND type IN (${ph(ACTIVITY_POINT_TYPES.length)}) THEN points ELSE 0 END) AS game_pts,
              SUM(CASE WHEN points > 0 AND (type IN (${ph(ACTIVITY_EXTRA_TYPES.length)}) OR (type = 'manual' AND (${ACTIVITY_MANUAL_KEYWORDS.map(() => "comment LIKE ?").join(" OR ")})))
                       THEN points ELSE 0 END) AS bonus_pts,
              SUM(CASE WHEN type = 'aram' THEN games ELSE 0 END) AS aram_games,
              SUM(CASE WHEN type = 'normal' THEN games ELSE 0 END) AS normal_games,
              SUM(CASE WHEN type = 'flex' THEN games ELSE 0 END) AS flex_games,
              SUM(CASE WHEN type = 'solo' THEN games ELSE 0 END) AS solo_games
       FROM point_logs GROUP BY member_id
     ) e ON e.member_id = m.id
     LEFT JOIN (SELECT member_id, SUM(delta) AS total FROM activity_adjust_logs GROUP BY member_id) adj ON adj.member_id = m.id
     WHERE COALESCE(m.status, 'active') NOT IN ('withdraw', 'black')`,
    [...ACTIVITY_POINT_TYPES, ...ACTIVITY_EXTRA_TYPES, ...ACTIVITY_MANUAL_KEYWORDS.map(k => `%${k}%`)]
  )) as [any[], any];
  return rows
    .map(r => {
      const gamePoints = Number(r.game_pts);
      const bonusPoints = Number(r.bonus_pts);
      const adjust = Number(r.adjust);
      return {
        id: Number(r.id),
        nickname: r.nickname ?? "",
        score: Math.max(0, gamePoints + bonusPoints + adjust),
        gamePoints, bonusPoints, adjust,
        aramGames: Number(r.aram_games),
        normalGames: Number(r.normal_games),
        flexGames: Number(r.flex_games),
        soloGames: Number(r.solo_games),
        scrimGames: Number(r.scrim_games),
        totalPoints: Number(r.total_points ?? 0),
      };
    })
    .sort((a, b) => b.score - a.score || a.id - b.id);
}

/** 한 사람의 활동 점수에 들어간 포인트 기록 (최근 순, 최대 1000줄) — 상세 팝업용 */
export async function listActivityEarnLogs(pool: mysql.Pool, memberId: number): Promise<ActivityEarnLog[]> {
  const [rows] = (await pool.query(
    `SELECT id, points, type, games, comment, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
     FROM point_logs
     WHERE member_id = ? AND points > 0
       AND (type IN (${ph(ACTIVITY_POINT_TYPES.length)}) OR type IN (${ph(ACTIVITY_EXTRA_TYPES.length)})
            OR (type = 'manual' AND (${ACTIVITY_MANUAL_KEYWORDS.map(() => "comment LIKE ?").join(" OR ")})))
     ORDER BY created_at DESC, id DESC
     LIMIT 1000`,
    [memberId, ...ACTIVITY_POINT_TYPES, ...ACTIVITY_EXTRA_TYPES, ...ACTIVITY_MANUAL_KEYWORDS.map(k => `%${k}%`)]
  )) as [any[], any];
  const gameTypes: readonly string[] = ACTIVITY_POINT_TYPES;
  return rows.map(r => ({
    id: Number(r.id),
    kind: gameTypes.includes(r.type) ? "game" : "bonus",
    type: String(r.type),
    points: Number(r.points),
    games: Number(r.games ?? 0),
    comment: r.comment ?? "",
    createdAt: r.created_at,
  }));
}
