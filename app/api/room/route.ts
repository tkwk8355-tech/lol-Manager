import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { isAdminRole, requireAuth } from "@/lib/auth";
import {
  CATALOG, CATALOG_MAP, EXPAND_PRICE, EXPAND_STEP, MAX_COPIES, MAX_ROOMS, ROOM_ADD_PRICE, ROOM_MAX_SIZE, availableCount, canBuyMore, clampRoomSize, growRoomItems, isDoll, findDoorSpot, findExitSpot, isFurniture, isOnceOnly,
  newExtraRoom, parseExtraRooms, parseRoom, priceOf, validateRoom, type RoomData,
} from "@/lib/roomShared";

// =============================================================
// 방꾸미기 / 프로필
// GET  /api/room               → 내 방(들) + 내 프로필 + 가진 물건 + 내 포인트
// GET  /api/room?userId=3      → 다른 사람 방 구경 (보기만)
//      응답: room = 메인 방, rooms = [메인 방, 옆방...] (문을 누르면 rooms[to]로 넘어간다)
// POST { action: "buy", key }                    → 포인트로 사기 (point_logs에 'shop'으로 남음)
// POST { action: "save", rooms: [...] }          → 모든 방 배치 저장 (가구 개수는 방들 합계로 검사)
//      (예전 화면: { action: "save", wallpaper, flooring, items } → 메인 방만)
// POST { action: "frame" | "icon", key }         → 프로필 테두리 / 아이콘 바꾸기
// POST { action: "expand", roomIndex }           → 그 방 넓히기 (가로 · 세로 EXPAND_STEP칸, EXPAND_PRICE 포인트, point_logs 'shop')
// POST { action: "addRoom" }                     → 옆방 추가 (ROOM_ADD_PRICE 포인트). 메인 방과 새 방에 서로 가는 문을 달아 준다
// =============================================================

export const dynamic = "force-dynamic";

/** 테스트용 운영진 계정 (닉네임 + 운영진 권한 둘 다 맞아야 한다): 모든 가구 · 벽지 · 바닥을 가진 것으로 본다 (DB에 넣지 않음) */
const ALL_ITEMS_NICKNAME = "옵타론";

async function loadOwned(userId: number): Promise<Record<string, number>> {
  const [rows] = await getPool().query(
    "SELECT item_key, COUNT(*) AS n FROM user_items WHERE user_id = ? GROUP BY item_key", [userId]
  ) as [any[], unknown];
  const owned: Record<string, number> = Object.fromEntries(rows.map(r => [r.item_key, Number(r.n)]));
  // 클랜원 전용 가구: 계정 닉네임이 맞으면 1개 가진 것으로 본다 (DB에 넣지 않음)
  const [urows] = await getPool().query("SELECT nickname, role FROM users WHERE id = ?", [userId]) as [any[], unknown];
  const nickname: string | null = urows[0]?.nickname ?? null;
  for (const c of CATALOG) if (c.exclusive && nickname === c.exclusive) owned[c.key] = Math.max(owned[c.key] ?? 0, 1);
  if (nickname === ALL_ITEMS_NICKNAME && isAdminRole(urows[0]?.role)) {
    for (const c of CATALOG) {
      const max = isFurniture(c.cat) ? MAX_COPIES : c.cat === "wallpaper" || c.cat === "flooring" ? 1 : 0;
      const need = max - availableCount({}, c.key); // 기본 제공 개수는 빼고 채운다
      if (need > (owned[c.key] ?? 0)) owned[c.key] = need;
    }
  }
  return owned;
}

async function loadProfile(userId: number) {
  const [rows] = await getPool().query(
    `SELECT u.id, u.nickname, u.role, u.member_id, m.total_points,
            r.wallpaper, r.flooring, r.items, r.frame, r.icon, r.size, r.extra_rooms
     FROM users u
     LEFT JOIN members m ON m.id = u.member_id
     LEFT JOIN user_rooms r ON r.user_id = u.id
     WHERE u.id = ?`,
    [userId]
  ) as [any[], unknown];
  return rows[0] ?? null;
}

/** DB 한 줄 → 방 목록 [메인, 옆방...] */
const roomsOf = (p: { wallpaper: string | null; flooring: string | null; items: string | null; size: unknown; extra_rooms: string | null }): RoomData[] =>
  [parseRoom(p.wallpaper, p.flooring, p.items, p.size), ...parseExtraRooms(p.extra_rooms)];

/** 방 목록 저장 (메인 방은 원래 칸들, 옆방은 extra_rooms JSON). conn을 넘기면 그 트랜잭션 안에서 */
const writeRooms = async (db: { query: (sql: string, args: unknown[]) => Promise<unknown> }, userId: number, rooms: RoomData[]) => {
  const [main, ...extra] = rooms;
  await db.query(
    `INSERT INTO user_rooms (user_id, wallpaper, flooring, items, extra_rooms) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE wallpaper = VALUES(wallpaper), flooring = VALUES(flooring), items = VALUES(items), extra_rooms = VALUES(extra_rooms)`,
    [userId, main.wallpaper, main.flooring, JSON.stringify(main.items), extra.length ? JSON.stringify(extra) : null]
  );
};

const frameOf = (key: string | null) => (key && CATALOG_MAP[key]?.cat === "frame" ? key : "frame_none");
const iconOf = (key: string | null) => (key && CATALOG_MAP[key]?.cat === "icon" ? key : "icon_letter");

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const me = auth.session.userId;
  const target = Number(req.nextUrl.searchParams.get("userId") || me);
  if (!Number.isInteger(target) || target <= 0) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  try {
    await ensureSchema();
    const p = await loadProfile(target);
    if (!p) return NextResponse.json({ error: "없는 사용자예요." }, { status: 404 });
    const rooms = roomsOf(p);
    const base = {
      owner: { userId: p.id, nickname: p.nickname, role: p.role, frame: frameOf(p.frame), icon: iconOf(p.icon) },
      room: rooms[0],
      rooms,
    };
    if (target !== me) return NextResponse.json(base);
    return NextResponse.json({
      ...base,
      owned: await loadOwned(me),
      points: p.member_id ? Number(p.total_points ?? 0) : null, // null = 클랜원 명단과 연동 안 됨
    });
  } catch (err) {
    console.error("[room]", err);
    return NextResponse.json({ error: "방을 불러오지 못했어요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const userId = auth.session.userId;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  await ensureSchema();
  const pool = getPool();

  // ---------- 사기 ----------
  if (body.action === "buy") {
    const item = CATALOG_MAP[String(body.key ?? "")];
    if (!item) return NextResponse.json({ error: "없는 상품이에요." }, { status: 400 });
    if (item.gacha && !isDoll(item)) return NextResponse.json({ error: "가챠샵에서만 얻을 수 있는 가구예요." }, { status: 400 });
    const price = priceOf(item); // 가구는 추가 1개 가격(EXTRA_FURNITURE_PRICE)
    if (price <= 0) return NextResponse.json({ error: "무료 상품이라 살 필요 없어요." }, { status: 400 });

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [urows] = await conn.query("SELECT member_id FROM users WHERE id = ? FOR UPDATE", [userId]) as [any[], unknown];
      const memberId: number | null = urows[0]?.member_id ?? null;
      if (!memberId) {
        await conn.rollback();
        return NextResponse.json({ error: "클랜원 명단과 연동된 계정만 포인트로 살 수 있어요. 운영진에게 연동을 요청해 주세요." }, { status: 400 });
      }
      const [crows] = await conn.query(
        "SELECT COUNT(*) AS n FROM user_items WHERE user_id = ? AND item_key = ?", [userId, item.key]
      ) as [any[], unknown];
      const have = Number(crows[0]?.n ?? 0);
      if (!canBuyMore({ [item.key]: have }, item.key)) { // 가구는 무료 2개까지 합쳐서 MAX_COPIES개
        await conn.rollback();
        return NextResponse.json({ error: isOnceOnly(item.cat) ? "이미 갖고 있어요." : `같은 가구는 ${MAX_COPIES}개까지 살 수 있어요.` }, { status: 400 });
      }
      // 포인트가 모자라면 차감되지 않는다 (동시에 눌러도 마이너스가 되지 않게 조건부 UPDATE)
      const [upd] = await conn.query(
        "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
        [price, memberId, price]
      ) as [any, unknown];
      if (!upd.affectedRows) {
        await conn.rollback();
        return NextResponse.json({ error: `포인트가 부족해요. (${price}P 필요)` }, { status: 400 });
      }
      await conn.query(
        `INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'shop', 0, ?, ?)`,
        [memberId, -price, `[방꾸미기] ${item.name}${isFurniture(item.cat) && !item.gacha ? " (추가)" : ""}`, userId]
      );
      await conn.query("INSERT INTO user_items (user_id, item_key, price) VALUES (?, ?, ?)", [userId, item.key, price]);
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      console.error("[room/buy]", err);
      return NextResponse.json({ error: "구매에 실패했어요." }, { status: 500 });
    } finally {
      conn.release();
    }
    const p = await loadProfile(userId);
    return NextResponse.json({ ok: true, owned: await loadOwned(userId), points: Number(p?.total_points ?? 0) });
  }

  // ---------- 방 저장 ----------
  if (body.action === "save") {
    const owned = await loadOwned(userId);
    const [[row]] = await pool.query("SELECT wallpaper, flooring, items, size, extra_rooms FROM user_rooms WHERE user_id = ?", [userId]) as [any[], unknown];
    const current = row ? roomsOf(row) : [parseRoom(null, null, null)];
    // 예전 화면은 메인 방 하나만 보낸다 → 옆방은 그대로 두고 메인 방만 바꾼다
    const raws: unknown[] = Array.isArray(body.rooms) ? body.rooms : [body, ...current.slice(1)];
    if (raws.length !== current.length) return NextResponse.json({ error: "방 개수가 맞지 않아요. 새로고침해 주세요." }, { status: 400 });
    const used: Record<string, number> = {}; // 가구는 모든 방 합계로 센다
    const rooms: RoomData[] = [];
    for (let i = 0; i < raws.length; i++) {
      // 방 크기는 서버에 저장된 값만 믿는다
      const v = validateRoom(raws[i], owned, current[i].size, { used, index: i, roomCount: current.length });
      if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
      rooms.push(v.room);
    }
    await writeRooms(pool, userId, rooms);
    return NextResponse.json({ ok: true, room: rooms[0], rooms });
  }

  // 포인트 쓰는 공통 부분: 클랜원 연동 확인 → 조건부 차감 → point_logs. 실패하면 오류 응답, 성공하면 null
  const spend = async (conn: any, price: number, comment: string, what: string): Promise<NextResponse | null> => {
    const [urows] = await conn.query("SELECT member_id FROM users WHERE id = ? FOR UPDATE", [userId]) as [any[], unknown];
    const memberId: number | null = urows[0]?.member_id ?? null;
    if (!memberId) return NextResponse.json({ error: `클랜원 명단과 연동된 계정만 포인트로 ${what} 수 있어요. 운영진에게 연동을 요청해 주세요.` }, { status: 400 });
    // 포인트가 모자라면 차감되지 않는다 (동시에 눌러도 마이너스가 되지 않게 조건부 UPDATE)
    const [upd] = await conn.query(
      "UPDATE members SET total_points = total_points - ? WHERE id = ? AND total_points >= ?",
      [price, memberId, price]
    ) as [any, unknown];
    if (!upd.affectedRows) return NextResponse.json({ error: `포인트가 부족해요. (${price}P 필요)` }, { status: 400 });
    await conn.query(
      `INSERT INTO point_logs (member_id, points, type, games, comment, given_by) VALUES (?, ?, 'shop', 0, ?, ?)`,
      [memberId, -price, comment, userId]
    );
    return null;
  };
  const pointsNow = async (conn: any) => {
    const [[m]] = await conn.query(
      "SELECT m.total_points FROM users u JOIN members m ON m.id = u.member_id WHERE u.id = ?", [userId]
    ) as [any[], unknown];
    return Number(m?.total_points ?? 0);
  };

  // ---------- 방 넓히기 (방마다) ----------
  if (body.action === "expand") {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("INSERT IGNORE INTO user_rooms (user_id) VALUES (?)", [userId]);
      const [[row]] = await conn.query("SELECT wallpaper, flooring, items, size, extra_rooms FROM user_rooms WHERE user_id = ? FOR UPDATE", [userId]) as [any[], unknown];
      const rooms = roomsOf(row);
      const index = Number(body.roomIndex ?? 0);
      if (!Number.isInteger(index) || index < 0 || index >= rooms.length) {
        await conn.rollback();
        return NextResponse.json({ error: "없는 방이에요." }, { status: 400 });
      }
      const cur = rooms[index].size;
      if (cur >= ROOM_MAX_SIZE) {
        await conn.rollback();
        return NextResponse.json({ error: `이미 최대 크기(${ROOM_MAX_SIZE} × ${ROOM_MAX_SIZE})예요.` }, { status: 400 });
      }
      const next = Math.min(cur + EXPAND_STEP, ROOM_MAX_SIZE);
      const items = growRoomItems(rooms[index].items, cur, next); // 출구 발판은 새 앞쪽 끝 줄로
      const label = rooms.length > 1 ? `방 ${index + 1} ` : "";
      const fail = await spend(conn, EXPAND_PRICE, `[방꾸미기] ${label}넓히기 ${cur}×${cur} → ${next}×${next}`, "넓힐");
      if (fail) { await conn.rollback(); return fail; }
      if (index === 0) {
        await conn.query("UPDATE user_rooms SET size = ?, items = ? WHERE user_id = ?", [next, JSON.stringify(items), userId]);
      } else {
        const extra = rooms.slice(1).map((r, i) => (i + 1 === index ? { ...r, size: next, items } : r));
        await conn.query("UPDATE user_rooms SET extra_rooms = ? WHERE user_id = ?", [JSON.stringify(extra), userId]);
      }
      const points = await pointsNow(conn);
      await conn.commit();
      return NextResponse.json({ ok: true, roomIndex: index, size: next, points });
    } catch (err) {
      await conn.rollback().catch(() => {});
      console.error("[room/expand]", err);
      return NextResponse.json({ error: "방을 넓히지 못했어요." }, { status: 500 });
    } finally {
      conn.release();
    }
  }

  // ---------- 옆방 추가 ----------
  // 메인 방에는 새 방으로 가는 문, 새 방에는 메인 방으로 돌아오는 문을 달아 준다
  // (메인 방 벽이 꽉 찼으면 앞쪽 바닥에 출구 발판, 그것도 자리가 없으면 새 방 쪽만)
  if (body.action === "addRoom") {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("INSERT IGNORE INTO user_rooms (user_id) VALUES (?)", [userId]);
      const [[row]] = await conn.query("SELECT wallpaper, flooring, items, size, extra_rooms FROM user_rooms WHERE user_id = ? FOR UPDATE", [userId]) as [any[], unknown];
      const rooms = roomsOf(row);
      if (rooms.length >= MAX_ROOMS) {
        await conn.rollback();
        return NextResponse.json({ error: `방은 ${MAX_ROOMS}개까지 만들 수 있어요.` }, { status: 400 });
      }
      const index = rooms.length;
      const fail = await spend(conn, ROOM_ADD_PRICE, `[방꾸미기] 옆방 추가 (방 ${index + 1})`, "방을 추가할");
      if (fail) { await conn.rollback(); return fail; }
      const main = rooms[0];
      const door = findDoorSpot(main.items, index, main.size) ?? findExitSpot(main.items, index, main.size);
      const next: RoomData[] = [
        door ? { ...main, items: [...main.items, door] } : main,
        ...rooms.slice(1),
        newExtraRoom(0),
      ];
      await writeRooms(conn, userId, next);
      const points = await pointsNow(conn);
      await conn.commit();
      return NextResponse.json({ ok: true, rooms: next, roomIndex: index, doorPlaced: !!door, points });
    } catch (err) {
      await conn.rollback().catch(() => {});
      console.error("[room/addRoom]", err);
      return NextResponse.json({ error: "방을 추가하지 못했어요." }, { status: 500 });
    } finally {
      conn.release();
    }
  }

  // ---------- 프로필 테두리 / 아이콘 ----------
  if (body.action === "frame" || body.action === "icon") {
    const cat = body.action; // 'frame' | 'icon' — 컬럼 이름과 같다
    const key = String(body.key ?? "");
    const label = cat === "frame" ? "테두리" : "아이콘";
    if (CATALOG_MAP[key]?.cat !== cat) return NextResponse.json({ error: `없는 ${label}예요.` }, { status: 400 });
    if (availableCount(await loadOwned(userId), key) < 1) return NextResponse.json({ error: `갖고 있지 않은 ${label}예요.` }, { status: 400 });
    await pool.query(
      cat === "frame"
        ? "INSERT INTO user_rooms (user_id, frame) VALUES (?, ?) ON DUPLICATE KEY UPDATE frame = VALUES(frame)"
        : "INSERT INTO user_rooms (user_id, icon) VALUES (?, ?) ON DUPLICATE KEY UPDATE icon = VALUES(icon)",
      [userId, key]
    );
    return NextResponse.json({ ok: true, [cat]: key });
  }

  return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
}
