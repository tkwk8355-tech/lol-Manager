// =============================================================
// 가챠샵 (서버 전용): 쿠폰 개수 조회 · 쿠폰 1장 쓰기
// - 쿠폰은 users.id 기준으로 저장된다 (gacha_coupons.used_at 이 NULL 이면 안 쓴 쿠폰)
// - 쓰는 건 가장 오래된 쿠폰부터 한 장, 트랜잭션 안에서 잠그고 쓴다 (동시에 눌러도 한 장씩만)
// - 가구 뽑기(set 이 있는 뽑기: 한교동 han · 가구 gagu): 쿠폰을 쓴 같은 트랜잭션에서 그 묶음의 가구 하나를 뽑아 user_items 에 넣는다 (price = 0)
//   이미 MAX_COPIES 개 가진 가구는 빼고 뽑는다. 다 모았으면 쿠폰을 쓰지 않는다.
// - 쿠폰이 없고 포인트로 돌리면(payWithPoints): 같은 트랜잭션에서 GACHA_POINT_PRICE 를 빼고(point_logs 'shop')
//   source 'points' 쿠폰을 한 장 만들어 바로 쓴 것으로 남긴다. 다 모았거나 실패하면 포인트도 그대로.
// - 가챠권 구매(buyGachaTickets): 묶음 가격을 빼고(point_logs 'shop') source 'shop' 쿠폰을 그 장수만큼 만든다 (안 쓴 상태)
// =============================================================

import { randomInt } from "crypto";
import type mysql from "mysql2/promise";
import { getPool, ensureSchema } from "@/lib/db";
import { GACHA_BOXES, GACHA_FREE_TEST, GACHA_POINT_PRICE, type GachaBoxKey, type GachaPrize } from "@/lib/gachaShared";

export type BuyResult =
  | { ok: true; coupons: number; points: number }
  | { ok: false; reason: "no_member" | "no_points" };

/** 가챠권 count장을 price 포인트에 산다 (묶음은 route 에서 GACHA_TICKET_PACKS 로 확인) */
export const buyGachaTickets = async (userId: number, count: number, price: number): Promise<BuyResult> => {
  await ensureSchema();
  const conn: mysql.PoolConnection = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [urows] = await conn.query("SELECT member_id FROM users WHERE id = ? FOR UPDATE", [userId]) as [any[], unknown];
    const memberId: number | null = urows[0]?.member_id ?? null;
    if (!memberId) { await conn.rollback(); return { ok: false, reason: "no_member" }; }
    // 포인트가 모자라면 차감되지 않는다 (동시에 눌러도 마이너스가 되지 않게 조건부 UPDATE)
    const [upd] = await conn.query(
      "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?", [price, memberId, price]
    ) as [any, unknown];
    if (!upd.affectedRows) { await conn.rollback(); return { ok: false, reason: "no_points" }; }
    await conn.query(
      `INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'shop', 0, ?, ?)`,
      [memberId, -price, `[가챠샵] 가챠권 ${count}장 구매`, userId]
    );
    const [log] = await conn.query("SELECT LAST_INSERT_ID() AS id") as [any[], unknown];
    const refId = Number(log[0]?.id ?? 0) || null;
    for (let i = 0; i < count; i++) {
      await conn.query("INSERT INTO gacha_coupons (user_id, member_id, source, ref_id) VALUES (?, ?, 'shop', ?)", [userId, memberId, refId]);
    }
    const [[m]] = await conn.query("SELECT total_points FROM members WHERE id = ?", [memberId]) as [any[], unknown];
    const [[left]] = await conn.query(
      "SELECT COUNT(*) AS n FROM gacha_coupons WHERE user_id = ? AND used_at IS NULL", [userId]
    ) as [any[], unknown];
    await conn.commit();
    return { ok: true, coupons: Number(left?.n ?? 0), points: Number(m?.total_points ?? 0) };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};
import { MAX_COPIES, gachaFurniture } from "@/lib/roomShared";

export const countGachaCoupons = async (userId: number): Promise<number> => {
  await ensureSchema();
  const [[row]] = await getPool().query(
    "SELECT COUNT(*) AS n FROM gacha_coupons WHERE user_id = ? AND used_at IS NULL", [userId]
  ) as [any[], unknown];
  return Number(row?.n ?? 0);
};

/** 내 포인트 (클랜원 명단과 연동 안 된 계정이면 null) */
export const loadGachaPoints = async (userId: number): Promise<number | null> => {
  await ensureSchema();
  const [[row]] = await getPool().query(
    "SELECT m.total_points FROM users u JOIN members m ON m.id = u.member_id WHERE u.id = ?", [userId]
  ) as [any[], unknown];
  return row ? Number(row.total_points ?? 0) : null;
};

export type SpendResult =
  | { ok: true; couponId: number; remaining: number; prize: GachaPrize | null; points: number | null }
  | { ok: false; reason: "no_coupon" | "all_collected" | "no_member" | "no_points" };

/** 가구 뽑기: 아직 MAX_COPIES 개가 안 된 가구 중 하나를 골라 지급. 다 모았으면 null */
const grantFurniture = async (conn: mysql.PoolConnection, userId: number, set: Parameters<typeof gachaFurniture>[0]): Promise<GachaPrize | null> => {
  const pool = gachaFurniture(set);
  if (!pool.length) return null;
  const [rows] = await conn.query(
    "SELECT item_key, COUNT(*) AS n FROM user_items WHERE user_id = ? AND item_key IN (?) GROUP BY item_key",
    [userId, pool.map(c => c.key)]
  ) as [any[], unknown];
  const have: Record<string, number> = {};
  for (const r of rows) have[r.item_key] = Number(r.n);
  const left = pool.filter(c => (have[c.key] ?? 0) < MAX_COPIES);
  if (!left.length) return null;
  const pick = left[randomInt(left.length)];
  await conn.query("INSERT INTO user_items (user_id, item_key, price) VALUES (?, ?, 0)", [userId, pick.key]);
  return { key: pick.key, name: pick.name, count: (have[pick.key] ?? 0) + 1 };
};

/** 쿠폰 1장을 쓰고 (가구 뽑기면 가구도 지급) 남은 개수를 돌려준다
 *  GACHA_FREE_TEST 면 쿠폰은 건드리지 않고 상품만 지급 (couponId = 0) */
export const spendGachaCoupon = async (userId: number, box: GachaBoxKey, payWithPoints = false): Promise<SpendResult> => {
  await ensureSchema();
  const conn: mysql.PoolConnection = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [[coupon]] = GACHA_FREE_TEST ? [[null]] : await conn.query(
      "SELECT id FROM gacha_coupons WHERE user_id = ? AND used_at IS NULL ORDER BY id LIMIT 1 FOR UPDATE", [userId]
    ) as [any[], unknown];
    const boxInfo = GACHA_BOXES.find(b => b.key === box);
    const title = boxInfo?.title ?? box;
    let memberId: number | null = null; // 포인트로 낼 때만
    if (!coupon && !GACHA_FREE_TEST) {
      if (!payWithPoints) {
        await conn.rollback();
        return { ok: false, reason: "no_coupon" };
      }
      const [urows] = await conn.query("SELECT member_id FROM users WHERE id = ? FOR UPDATE", [userId]) as [any[], unknown];
      memberId = urows[0]?.member_id ?? null;
      if (!memberId) {
        await conn.rollback();
        return { ok: false, reason: "no_member" };
      }
      // 포인트가 모자라면 차감되지 않는다 (동시에 눌러도 마이너스가 되지 않게 조건부 UPDATE)
      const [upd] = await conn.query(
        "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
        [GACHA_POINT_PRICE, memberId, GACHA_POINT_PRICE]
      ) as [any, unknown];
      if (!upd.affectedRows) {
        await conn.rollback();
        return { ok: false, reason: "no_points" };
      }
    }
    let prize: GachaPrize | null = null;
    if (boxInfo?.set) {
      prize = await grantFurniture(conn, userId, boxInfo.set);
      if (!prize) {
        await conn.rollback(); // 다 모았으면 쿠폰을 쓰지 않는다
        return { ok: false, reason: "all_collected" };
      }
    }
    const usedFor = `가챠샵 ${title}${prize ? ` · ${prize.name}` : ""}`.slice(0, 100);
    let couponId = coupon?.id ?? 0;
    if (coupon) {
      await conn.query("UPDATE gacha_coupons SET used_at = NOW(), used_for = ? WHERE id = ?", [usedFor, coupon.id]);
    } else if (memberId) {
      // 포인트로 산 쿠폰: 만들자마자 쓴 것으로 남긴다
      await conn.query(
        `INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'shop', 0, ?, ?)`,
        [memberId, -GACHA_POINT_PRICE, `[가챠샵] ${title}${prize ? ` · ${prize.name}` : ""}`.slice(0, 200), userId]
      );
      const [ins] = await conn.query(
        "INSERT INTO gacha_coupons (user_id, member_id, source, used_at, used_for) VALUES (?, ?, 'points', NOW(), ?)",
        [userId, memberId, usedFor]
      ) as [any, unknown];
      couponId = Number(ins.insertId);
    }
    let points: number | null = null;
    if (memberId) {
      const [[m]] = await conn.query("SELECT total_points FROM members WHERE id = ?", [memberId]) as [any[], unknown];
      points = Number(m?.total_points ?? 0);
    }
    const [[left]] = await conn.query(
      "SELECT COUNT(*) AS n FROM gacha_coupons WHERE user_id = ? AND used_at IS NULL", [userId]
    ) as [any[], unknown];
    await conn.commit();
    return { ok: true, couponId, remaining: Number(left?.n ?? 0), prize, points };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};
