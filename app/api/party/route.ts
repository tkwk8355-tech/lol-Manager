import { NextRequest, NextResponse } from "next/server";
import mysql from "mysql2/promise";
import { getPool, ensureSchema } from "@/lib/db";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { getMatchIds, getMatch } from "@/lib/riot";
import { givePoints, updateLastAchieved } from "@/lib/points";

export const dynamic = "force-dynamic";

const MODES = ["aram", "arena", "normal", "flex", "solo", "scrim"];

interface PartyRow {
  id: number;
  mode: string;
  max_size: number;
  status: string;
  host_user_id: number;
  host_nickname: string;
  note: string | null;
  start_at: string | null;
  created_at: string;
}
// 참가자 이름 검증: 활동 중인 클랜원의 본계정 game_name만 허용한다.
// 대소문자/띄어쓰기는 무시하고, 저장은 DB에 있는 본계정 이름 그대로 한다. 중복은 하나만 남긴다.
async function resolveParticipantNicks(pool: mysql.Pool, nicknames: string[]): Promise<{ names: string[]; unknown: string[] }> {
  if (nicknames.length === 0) return { names: [], unknown: [] };
  const [rows] = await pool.query(
    `SELECT a.game_name FROM accounts a
     JOIN members m ON m.id = a.member_id
     WHERE a.is_main = 1 AND m.status NOT IN ('withdraw', 'black')`
  ) as [any[], any];
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const byNorm = new Map<string, string>(rows.map((r: any) => [norm(r.game_name), r.game_name]));
  const names: string[] = [], unknown: string[] = [];
  for (const n of nicknames) {
    const hit = byNorm.get(norm(n));
    if (!hit) unknown.push(n);
    else if (!names.includes(hit)) names.push(hit);
  }
  return { names, unknown };
}

interface ParticipantRow {
  party_id: number;
  user_id: number | null;
  nickname: string;
  line: string | null;
  is_waiting: number;
}

function toKstString(val: string | Date | null): string | null {
  if (!val) return null;
  const ms = val instanceof Date ? val.getTime() : new Date(val).getTime();
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

function shapeParty(p: PartyRow, participants: ParticipantRow[]) {
  return {
    id: p.id,
    mode: p.mode,
    maxSize: p.max_size,
    status: p.status,
    hostUserId: p.host_user_id,
    hostNickname: p.host_nickname,
    note: p.note,
    startAt: toKstString(p.start_at),
    createdAt: toKstString(p.created_at)!,
    participants: participants.filter((pp) => !pp.is_waiting).map((pp) => ({
      userId: pp.user_id,
      nickname: pp.nickname,
    })),
    waiting: [],
  };
}

// GET /api/party?mode=...
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    const mode = new URL(req.url).searchParams.get("mode");
    if (!mode || (mode !== "all" && !MODES.includes(mode))) {
      return NextResponse.json({ error: "mode가 필요합니다." }, { status: 400 });
    }
    await ensureSchema();
    const pool = getPool();

    const [parties] = mode === "all"
      ? await pool.query(
          `SELECT id, mode, max_size, status, host_user_id, host_nickname, note, start_at, created_at
           FROM parties WHERE status != 'ended' ORDER BY COALESCE(start_at, created_at) ASC LIMIT 50`
        ) as [PartyRow[], any]
      : await pool.query(
          `SELECT id, mode, max_size, status, host_user_id, host_nickname, note, start_at, created_at
           FROM parties WHERE mode = ? AND status != 'ended' ORDER BY COALESCE(start_at, created_at) ASC LIMIT 50`,
          [mode]
        ) as [PartyRow[], any];

    if (parties.length === 0) return NextResponse.json({ parties: [] });

    const ids = parties.map((p) => p.id);
    const ph = ids.map(() => "?").join(",");
    const [participants] = await pool.query(
      `SELECT party_id, user_id, nickname, line, is_waiting FROM party_participants WHERE party_id IN (${ph})`,
      ids
    ) as [ParticipantRow[], any];

    const [histRows] = await pool.query(
      `SELECT DISTINCT party_id, nickname FROM party_participant_history WHERE party_id IN (${ph})`,
      ids
    ) as [any[], any];

    const byParty = new Map<number, ParticipantRow[]>();
    for (const pp of participants) {
      if (!byParty.has(pp.party_id)) byParty.set(pp.party_id, []);
      byParty.get(pp.party_id)!.push(pp);
    }
    const histByParty = new Map<number, string[]>();
    for (const h of histRows) {
      if (!histByParty.has(h.party_id)) histByParty.set(h.party_id, []);
      histByParty.get(h.party_id)!.push(h.nickname);
    }

    // arena 모드면 참가자 puuid도 같이 내려줌 (로컬 LCU 도구용)
    const isArenaReq = mode === "arena";
    let puuidByNick: Map<string, string> = new Map();
    if (isArenaReq && parties.length > 0) {
      const allNicks = [...new Set([...participants.map(p => p.nickname), ...histRows.map((h: any) => h.nickname)])];
      if (allNicks.length > 0) {
        const nickPh = allNicks.map(() => "?").join(",");
        const [puuidRows] = await pool.query(
          `SELECT a.game_name, a.puuid FROM accounts a WHERE a.is_main = 1 AND a.game_name IN (${nickPh}) AND a.puuid IS NOT NULL`,
          allNicks
        ) as [any[], any];
        for (const r of puuidRows) puuidByNick.set(r.game_name, r.puuid);
      }
    }

    const result = parties.map((p) => ({
      ...shapeParty(p, byParty.get(p.id) ?? []),
      historyParticipants: histByParty.get(p.id) ?? [],
      ...(isArenaReq ? {
        participantPuuids: Object.fromEntries(
          (histByParty.get(p.id) ?? []).map(n => [n, puuidByNick.get(n) ?? null])
        )
      } : {}),
    }));
    return NextResponse.json({ parties: result });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "파티 조회 실패" }, { status: 500 });
  }
}

// POST /api/party — 파티 생성 (운영진만)
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (auth.session.role !== "admin" && auth.session.role !== "subadmin") {
    return NextResponse.json({ error: "운영진만 파티를 생성할 수 있습니다." }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const mode: string = body.mode;
    const note: string | null = body.note ? String(body.note).trim().slice(0, 255) : null;
    const nicknames: string[] = Array.isArray(body.participants)
      ? body.participants.map((n: string) => String(n).trim()).filter(Boolean)
      : [];

    if (!MODES.includes(mode)) {
      return NextResponse.json({ error: "모드를 선택하세요." }, { status: 400 });
    }

    let startAt: string | null = null;
    if (!body.startTime) {
      return NextResponse.json({ error: "시작 시간을 입력하세요." }, { status: 400 });
    }
    if (body.startTime) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(body.startTime).trim());
      if (!m) return NextResponse.json({ error: "시작 시간 형식이 올바르지 않습니다. (HH:mm)" }, { status: 400 });
      const hh = Number(m[1]), mm = Number(m[2]);
      if (hh > 23 || mm > 59) return NextResponse.json({ error: "시작 시간이 올바르지 않습니다." }, { status: 400 });
      const dateStr = body.startDate ? String(body.startDate).trim() : new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return NextResponse.json({ error: "날짜 형식이 올바르지 않습니다." }, { status: 400 });
      const p = (n: number) => String(n).padStart(2, "0");
      startAt = `${dateStr} ${p(hh)}:${p(mm)}:00`;

    }

    await ensureSchema();
    const pool = getPool();

    const resolved = await resolveParticipantNicks(pool, nicknames);
    if (resolved.unknown.length > 0) {
      return NextResponse.json({ error: `클랜원 목록에 없는 이름이 있어요: ${resolved.unknown.join(", ")}` }, { status: 400 });
    }
    nicknames.splice(0, nicknames.length, ...resolved.names);

    const { userId } = auth.session;
    const hostNickname = auth.session.nickname ?? "운영진";
    const maxSize = mode === "solo" ? 2 : 5;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.query(
        `INSERT INTO parties (mode, max_size, status, host_user_id, host_nickname, note, start_at)
         VALUES (?, ?, 'open', ?, ?, ?, ?)`,
        [mode, maxSize, userId, hostNickname, note, startAt]
      ) as any;
      const partyId = res.insertId;

      for (const nick of nicknames) {
        await conn.query(
          `INSERT INTO party_participants (party_id, user_id, nickname, line) VALUES (?, NULL, ?, NULL)`,
          [partyId, nick]
        );
        // 이력에도 기록
        await conn.query(
          `INSERT INTO party_participant_history (party_id, nickname) VALUES (?, ?)`,
          [partyId, nick]
        );
      }

      await conn.commit();
      return NextResponse.json({ id: partyId });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "파티 생성 실패" }, { status: 500 });
  }
}

// PATCH /api/party — 파티 참가자 수정 (운영진만)
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (auth.session.role !== "admin" && auth.session.role !== "subadmin") {
    return NextResponse.json({ error: "운영진만 수정할 수 있습니다." }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const partyId = Number(body.id);
    const nicknames: string[] = Array.isArray(body.participants)
      ? body.participants.map((n: string) => String(n).trim()).filter(Boolean)
      : [];
    if (!partyId) return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });

    await ensureSchema();
    const pool = getPool();

    const [rows] = await pool.query("SELECT id, status FROM parties WHERE id = ?", [partyId]) as [any[], any];
    if (!rows[0]) return NextResponse.json({ error: "존재하지 않는 파티입니다." }, { status: 404 });
    if (rows[0].status === "ended") return NextResponse.json({ error: "종료된 파티는 수정할 수 없습니다." }, { status: 400 });

    const resolved = await resolveParticipantNicks(pool, nicknames);
    if (resolved.unknown.length > 0) {
      return NextResponse.json({ error: `클랜원 목록에 없는 이름이 있어요: ${resolved.unknown.join(", ")}` }, { status: 400 });
    }
    nicknames.splice(0, nicknames.length, ...resolved.names);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // 기존 참가자 조회
      const [prevRows] = await conn.query(
        "SELECT nickname FROM party_participants WHERE party_id = ? AND is_waiting = 0",
        [partyId]
      ) as [any[], any];
      const prevNicks = new Set(prevRows.map((r: any) => r.nickname));
      // 새로운 사람이 들어온 경우에만 "새 파티"로 본다 (빠지기만 하거나 순서만 바뀐 건 같은 파티)
      const changed = nicknames.some(n => !prevNicks.has(n));

      // 기존 참가자 삭제 후 새 명단으로 교체
      await conn.query("DELETE FROM party_participants WHERE party_id = ?", [partyId]);
      for (const nick of nicknames) {
        await conn.query(
          `INSERT INTO party_participants (party_id, user_id, nickname, line) VALUES (?, NULL, ?, NULL)`,
          [partyId, nick]
        );
        // 새로운 사람이 들어온 경우에만 history에 새 명단 전체를 기록 (= 수습 참여 파티 +1)
        if (changed) {
          await conn.query(
            `INSERT INTO party_participant_history (party_id, nickname) VALUES (?, ?)`,
            [partyId, nick]
          );
        }
      }

      await conn.commit();
      return NextResponse.json({ ok: true });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "수정 실패" }, { status: 500 });
  }
}

// DELETE /api/party — 파티 종료(펑), 운영진만
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    let id: number;
    let memberGames: Record<string,number> | null = null;
    let cancel = false;
    const contentType = req.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => ({}));
      id = Number(body.id);
      memberGames = body.memberGames ?? null;
      cancel = body.cancel ?? false;
    } else {
      id = Number(new URL(req.url).searchParams.get("id"));
      cancel = new URL(req.url).searchParams.get("cancel") === "true";
    }
    if (!id) return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });

    await ensureSchema();
    const pool = getPool();
    const [rows] = await pool.query("SELECT id, mode, created_at, start_at, note FROM parties WHERE id = ?", [id]) as [any[], any];
    if (!rows[0]) return NextResponse.json({ error: "존재하지 않는 파티입니다." }, { status: 404 });
    const party = rows[0];

    if (cancel) {
      await pool.query("DELETE FROM parties WHERE id = ?", [id]);
      return NextResponse.json({ ok: true });
    }

    await pool.query("UPDATE parties SET status = 'ended', ended_at = NOW(), ended_by = ? WHERE id = ?", [auth.session.userId, id]);

    const givenBy = auth.session.userId;
    (async () => {
      try {
        if (party.mode === "aram" || party.mode === "arena") {
          if (memberGames) await awardAramPoints(pool, id, party, memberGames, givenBy);
        } else {
          await awardPartyPoints(pool, id, party, givenBy);
        }
        const [histRows] = await pool.query(
          `SELECT DISTINCT nickname FROM party_participant_history WHERE party_id = ?`, [id]
        ) as [any[], any];
        for (const h of histRows) {
          const [mRows] = await pool.query(
            `SELECT m.id FROM members m JOIN accounts a ON a.member_id=m.id AND a.is_main=1 AND a.game_name=?`,
            [h.nickname]
          ) as [any[], any];
          if (mRows[0]) await updateLastAchieved(pool, mRows[0].id);
        }
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : String(e);
        console.error("[points] 전적 조회 실패 (점수 미지급):", errMsg);
        try {
          await pool.query(
            `INSERT INTO point_logs (member_id, points, type, games, comment, given_by, ref_id, ref_table)
             VALUES (0, 0, 'award_error', 0, ?, ?, ?, 'party')`,
            [`[자동지급 실패] partyId=${id} err=${errMsg.slice(0, 200)}`, givenBy, id]
          );
        } catch (logErr) {
          console.error("[points] 실패 로그 기록도 실패:", logErr);
        }
      }
    })();

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "삭제 실패" }, { status: 500 });
  }
}

async function checkHasRookie(pool: mysql.Pool, histRows: any[]): Promise<boolean> {
  for (const h of histRows) {
    const [mRows] = await pool.query(
      `SELECT m.position FROM members m JOIN accounts a ON a.member_id = m.id AND a.is_main = 1 AND a.game_name = ?`,
      [h.nickname]
    ) as [any[], any];
    if (mRows[0]?.position === '수습') return true;
  }
  return false;
}

function toKstDateString(val: string | Date): string {
  const d = typeof val === 'string' ? new Date(val) : val;
  const shifted = new Date(d.getTime() - 6 * 60 * 60 * 1000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function partyLabel(party: PartyRow): string {
  const raw = party.start_at ?? party.created_at;
  const dt = new Date(new Date(raw).getTime() + 9 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(5, 16);
  const notePart = party.note ? ` ${party.note}` : "";
  return ` (${dt}${notePart})`;
}

// 수습이 이 파티 안에서 몇 "파티"를 했는지 센다.
// history에는 파티 생성 때, 그리고 명단이 바뀔 때마다 그 시점 명단 전체가 한 묶음(스냅샷)으로 쌓인다.
// 새로운 사람이 들어온 스냅샷만 새 파티로 보고, 그중 수습이 들어 있던 스냅샷 수를 센다.
// (예전 데이터에는 빠지기만 한 스냅샷도 섞여 있어서 COUNT(*) 대신 스냅샷을 복원해서 센다)
async function countRookieParties(pool: mysql.Pool, partyId: number, nickname: string): Promise<number> {
  const [rows] = await pool.query(
    `SELECT nickname, added_at FROM party_participant_history WHERE party_id = ? ORDER BY id`,
    [partyId]
  ) as [any[], any];
  return countPartiesFromHistory(rows, nickname);
}

function countPartiesFromHistory(rows: { nickname: string; added_at: string | Date }[], nickname: string): number {
  // 스냅샷 복원: 같은 이름이 다시 나오거나 기록 시각이 2초 넘게 벌어지면 새 묶음
  const snaps: Set<string>[] = [];
  let cur: Set<string> | null = null;
  let curStart = 0;
  for (const r of rows) {
    const t = new Date(r.added_at).getTime();
    if (!cur || cur.has(r.nickname) || Math.abs(t - curStart) > 2000) {
      cur = new Set<string>();
      curStart = t;
      snaps.push(cur);
    }
    cur.add(r.nickname);
  }
  let count = 0;
  let prev: Set<string> | null = null;
  for (const s of snaps) {
    const isNewParty = !prev || [...s].some((n) => !prev!.has(n));
    if (isNewParty && s.has(nickname)) count++;
    prev = s;
  }
  return count;
}

async function awardAramPoints(pool: mysql.Pool, partyId: number, party: PartyRow, memberGames: Record<string,number>, givenBy: number) {
  const [settingRows] = await pool.query(`SELECT points, min_games FROM party_point_settings WHERE mode = 'aram'`) as [any[], any];
  const cfg = settingRows[0] ?? { points: 5, min_games: 4 };
  const [histRows] = await pool.query(`SELECT DISTINCT nickname FROM party_participant_history WHERE party_id = ?`, [partyId]) as [any[], any];
  if (histRows.length < 2) return;
  const hasRookie = await checkHasRookie(pool, histRows);
  for (const h of histRows) {
    const games = memberGames[h.nickname] ?? 0;
    const [mRows] = await pool.query(
      `SELECT m.id AS member_id, m.position FROM members m JOIN accounts a ON a.member_id = m.id AND a.is_main = 1 AND a.game_name = ?`,
      [h.nickname]
    ) as [any[], any];
    if (!mRows.length) continue;
    const memberId = mRows[0].member_id;
    const isRookie = mRows[0].position === '수습';
    if (isRookie) continue;
    const partyDate = toKstDateString(party.start_at ?? party.created_at);
    const [prevLogs] = await pool.query(
      `SELECT pl.points, pl.games, pl.comment FROM point_logs pl JOIN parties p ON p.id = pl.ref_id AND pl.ref_table = 'party' WHERE pl.member_id = ? AND pl.type = 'aram' AND DATE(COALESCE(p.start_at, p.created_at) - INTERVAL 6 HOUR) = ?`,
      [memberId, partyDate]
    ) as [any[], any];
    let prevGames = 0, alreadyGotPoints = false;
    for (const pl of prevLogs) {
      prevGames += Number(pl.games ?? 0);
      // 수습 동반 보너스(+10)는 하루 판수 포인트가 아니므로 '이미 받음' 판정에서 제외한다
      if (Number(pl.points) > 0 && !String(pl.comment ?? "").includes("수습 동반 보너스")) alreadyGotPoints = true;
    }
    let rookieBonus = 0;
    if (hasRookie) {
      const rookieMemberIds: number[] = [];
      for (const h2 of histRows) {
        const [rm] = await pool.query(`SELECT m.id FROM members m JOIN accounts a ON a.member_id = m.id AND a.is_main = 1 AND a.game_name = ? WHERE m.position = '수습'`, [h2.nickname]) as [any[], any];
        if (rm[0]) rookieMemberIds.push(rm[0].id);
      }
      for (const rookieMemberId of rookieMemberIds) {
        const [bonusRows] = await pool.query(`SELECT id FROM rookie_bonus_log WHERE member_id = ? AND rookie_member_id = ?`, [memberId, rookieMemberId]) as [any[], any];
        if (bonusRows.length === 0) { rookieBonus = 10; break; }
      }
      if (rookieBonus > 0) {
        for (const rookieMemberId of rookieMemberIds) {
          await pool.query(`INSERT IGNORE INTO rookie_bonus_log (member_id, rookie_member_id) VALUES (?, ?)`, [memberId, rookieMemberId]);
        }
      }
    }
    const withMembersAram = histRows.filter((x: any) => x.nickname !== h.nickname).map((x: any) => x.nickname).join(",") || null;
    const totalGames = prevGames + games;
    if (games <= 0 && rookieBonus === 0) continue;
    if (totalGames >= cfg.min_games && !alreadyGotPoints) {
      await givePoints(pool, memberId, cfg.points, "aram", games, `칼바람 ${totalGames}판 달성${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersAram);
    } else if (totalGames < cfg.min_games && games > 0) {
      await givePoints(pool, memberId, 0, "aram", games, `칼바람 ${totalGames}판 누적 (미달)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersAram);
    } else if (alreadyGotPoints && games > 0) {
      // 수습 보너스가 같이 나가는 파티여도 판수 기록은 남긴다 (예전엔 rookieBonus>0이면 이 판수가 빠졌음)
      await givePoints(pool, memberId, 0, "aram", games, `칼바람 ${totalGames}판 누적 (추가)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersAram);
    }
    if (rookieBonus > 0) {
      await givePoints(pool, memberId, rookieBonus, "aram", 0, `칼바람 (수습 동반 보너스)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersAram);
    }
  }
}

async function awardPartyPoints(pool: mysql.Pool, partyId: number, party: PartyRow, givenBy: number) {
  const [settingRows] = await pool.query(`SELECT points, min_games FROM party_point_settings WHERE mode = ?`, [party.mode]) as [any[], any];
  const cfg = settingRows[0] ?? { points: 5, min_games: 3 };
  const pointsToGive = cfg.points;
  const minGames = cfg.min_games;
  const [histRows] = await pool.query(`SELECT DISTINCT nickname FROM party_participant_history WHERE party_id = ?`, [partyId]) as [any[], any];
  console.log(`[award] partyId=${partyId} mode=${party.mode} hist=${histRows.map((r:any)=>r.nickname).join(",")}`);
  if (histRows.length < 2) { console.log(`[award] skip: hist < 2`); return; }
  const memberData: { memberId: number; nickname: string; puuids: string[]; isRookie: boolean }[] = [];
  // 등록된 계정(puuid)이 하나도 없는 참가자 — 이 사람 판은 아무도 확인할 수 없다
  const noAccountNicks: string[] = [];
  for (const h of histRows) {
    const [mRows] = await pool.query(
      `SELECT m.id AS member_id, m.position, a.puuid FROM members m JOIN accounts main_a ON main_a.member_id = m.id AND main_a.is_main = 1 AND main_a.game_name = ? LEFT JOIN accounts a ON a.member_id = m.id AND a.puuid IS NOT NULL`,
      [h.nickname]
    ) as [any[], any];
    if (!mRows.length) { console.log(`[award] no member for nickname=${h.nickname}`); noAccountNicks.push(h.nickname); continue; }
    const memberId = mRows[0].member_id;
    const isRookie = mRows[0].position === '수습';
    const puuids = [...new Set(mRows.map((r: any) => r.puuid).filter(Boolean))] as string[];
    console.log(`[award] ${h.nickname} memberId=${memberId} puuids=${puuids.length}`);
    if (puuids.length) memberData.push({ memberId, nickname: h.nickname, puuids, isRookie });
    else noAccountNicks.push(h.nickname);
  }
  const baseTime = party.start_at
    ? new Date(party.start_at.replace(" ", "T") + "+09:00").getTime()
    : new Date(party.created_at.replace(" ", "T")).getTime();
  const partyDate = toKstDateString(party.start_at ?? party.created_at);
  const startTime = Math.floor(baseTime / 1000);
  const endTime = Math.floor((baseTime + 8 * 60 * 60 * 1000) / 1000);
  const queueIds = party.mode === "solo" ? [420] : party.mode === "flex" ? [440] : [400, 430];
  const pointType = party.mode === "solo" ? "solo" : party.mode === "flex" ? "flex" : "normal";
  const queueType = party.mode === "solo" || party.mode === "flex" ? "ranked" : "normal";
  console.log(`[award] startTime=${new Date(startTime*1000).toISOString()} endTime=${new Date(endTime*1000).toISOString()} queueIds=${queueIds} queueType=${queueType}`);
  const rookiePuuids = new Set(memberData.filter(m => m.isRookie).flatMap(m => m.puuids));
  const allPartyPuuids = new Set(memberData.flatMap((m) => m.puuids));
  const matchCache = new Map<string, any>();
  async function fetchMatch(mid: string) {
    if (!matchCache.has(mid)) matchCache.set(mid, await getMatch(mid));
    return matchCache.get(mid);
  }

  // 1단계: 참가자마다 등록 계정들로 파티 시간대·큐에 맞는 판을 먼저 모은다.
  // 시간대 판이 하나도 없는 사람은 괄호에 적은 부계정이 등록 안 됐을(또는 안 왔을) 가능성이 높다.
  const windowMatchIds = new Map<number, string[]>();
  for (const { memberId, puuids } of memberData) {
    const idResults = await Promise.all(
      puuids.map((puuid) =>
        getMatchIds(puuid, 50, startTime, queueType).catch((e) => {
          console.log(`[award] getMatchIds err puuid=${puuid}`, e.message);
          return [] as string[];
        })
      )
    );
    const inWindow: string[] = [];
    for (const mid of new Set(idResults.flat())) {
      try {
        const match = await fetchMatch(mid);
        const created = Math.floor(match.info.gameCreation / 1000);
        if (created < startTime || created > endTime) continue;
        if (!queueIds.includes(match.info.queueId)) continue;
        inWindow.push(mid);
      } catch { continue; }
    }
    windowMatchIds.set(memberId, inWindow);
  }
  const noRecordNicks = memberData.filter((m) => (windowMatchIds.get(m.memberId) ?? []).length === 0).map((m) => m.nickname);
  console.log(`[award] noAccount=${noAccountNicks.join(",")} noRecord=${noRecordNicks.join(",")}`);

  // 적립이 안 된(0점) 이유를 적는다. 나 말고 다른 참가자 때문이면 그 사람 이름을 남긴다.
  const blameNote = (selfNick: string): string => {
    const culprits = [...noAccountNicks, ...noRecordNicks];
    if (culprits.length === 0) return "";
    return ` [${culprits.map((n) => (n === selfNick ? "본인" : n)).join(", ")} 계정 미등록]`;
  };
  const clip = (s: string) => (s.length > 255 ? s.slice(0, 254) + "…" : s);

  // 확인 가능한 사람이 1명뿐이면 파티 판정을 할 수 없다 — 그래도 남은 사람에게 이유는 남긴다
  if (memberData.length < 2) {
    console.log(`[award] skip: memberData < 2`);
    for (const m of memberData) {
      if (m.isRookie) continue;
      const note = blameNote(m.nickname);
      if (!note) continue;
      const withMembers = histRows.filter((h: any) => h.nickname !== m.nickname).map((h: any) => h.nickname).join(",") || null;
      await givePoints(pool, m.memberId, 0, pointType, 0, clip(`파티 적립 안 됨${note}${partyLabel(party)}`), givenBy, partyId, 0, null, "party", withMembers);
    }
    return;
  }

  for (const { memberId, nickname, puuids, isRookie } of memberData) {
    const checkType = isRookie ? "rookie_session" : pointType;
    const partyStartAt = party.start_at ?? party.created_at;
    const partyDate = toKstDateString(partyStartAt);
    if (isRookie) {
      const [alreadyRows] = await pool.query(
        `SELECT pl.id FROM point_logs pl WHERE pl.member_id = ? AND pl.type = ? AND pl.ref_id = ? AND pl.ref_table = 'party'`,
        [memberId, checkType, partyId]
      ) as [any[], any];
      if (alreadyRows.length > 0) { console.log(`[award] skip rookie memberId=${memberId}: already logged`); continue; }
    }
    let prevGames = 0, alreadyGotPoints = false;
    if (!isRookie) {
      const [prevLogs] = await pool.query(
        `SELECT pl.points, pl.games, pl.comment FROM point_logs pl JOIN parties p ON p.id = pl.ref_id AND pl.ref_table = 'party' WHERE pl.member_id = ? AND pl.type = ? AND DATE(COALESCE(p.start_at, p.created_at) - INTERVAL 6 HOUR) = ?`,
        [memberId, checkType, partyDate]
      ) as [any[], any];
      for (const pl of prevLogs) {
        prevGames += Number(pl.games ?? 0);
        // 수습 동반 보너스(+10)는 하루 판수 포인트가 아니므로 '이미 받음' 판정에서 제외한다
        if (Number(pl.points) > 0 && !String(pl.comment ?? "").includes("수습 동반 보너스")) alreadyGotPoints = true;
      }
      if (alreadyGotPoints && rookiePuuids.size === 0) {
        console.log(`[award] skip memberId=${memberId}: already got ${checkType} on ${partyDate}`);
        continue;
      }
    }
    const myMatchIds = windowMatchIds.get(memberId) ?? [];
    console.log(`[award] memberId=${memberId} matchIds(in window)=${myMatchIds.length}`);
    let validGames = 0, playedWithRookie = false;
    for (const mid of myMatchIds) {
      try {
        const match = await fetchMatch(mid);
        const matchPuuids: string[] = match.info.participants.map((p: any) => p.puuid);
        const hasPartyMate = matchPuuids.some((p) => !puuids.includes(p) && allPartyPuuids.has(p));
        console.log(`[award] match=${mid} queueId=${match.info.queueId} hasPartyMate=${hasPartyMate} created=${new Date(match.info.gameCreation).toISOString()}`);
        if (!hasPartyMate) continue;
        validGames++;
        if (!isRookie && rookiePuuids.size > 0 && matchPuuids.some((p) => rookiePuuids.has(p))) playedWithRookie = true;
      } catch { continue; }
    }
    console.log(`[award] memberId=${memberId} validGames=${validGames} minGames=${minGames} isRookie=${isRookie} playedWithRookie=${playedWithRookie}`);
    if (isRookie) {
      const snapCount = await countRookieParties(pool, partyId, nickname);
      if (snapCount > 0) {
        const countableMode = party.mode === 'flex' || party.mode === 'scrim';
        const withMembers = histRows.filter((h: any) => h.nickname !== nickname).map((h: any) => h.nickname).join(",") || null;
        await givePoints(pool, memberId, 0, "rookie_session", validGames, `수습 파티 ${snapCount}회${partyLabel(party)}`, givenBy, partyId, countableMode ? snapCount : 0, null, "party", withMembers);
        console.log(`[award] rookie session recorded: memberId=${memberId} snapCount=${snapCount} countable=${countableMode}`);
      }
      continue;
    }
    let rookieBonus = 0;
    if (playedWithRookie) {
      const rookieMemberIds = memberData.filter(m => m.isRookie).map(m => m.memberId);
      for (const rookieMemberId of rookieMemberIds) {
        const [bonusRows] = await pool.query(`SELECT id FROM rookie_bonus_log WHERE member_id = ? AND rookie_member_id = ?`, [memberId, rookieMemberId]) as [any[], any];
        if (bonusRows.length === 0) { rookieBonus = 10; break; }
      }
      if (rookieBonus > 0) {
        for (const rookieMemberId of rookieMemberIds) {
          await pool.query(`INSERT IGNORE INTO rookie_bonus_log (member_id, rookie_member_id) VALUES (?, ?)`, [memberId, rookieMemberId]);
        }
      }
    }
    const withMembersNormal = memberData.filter(m => m.memberId !== memberId).map(m => m.nickname).join(",") || null;
    const totalGames = prevGames + validGames;
    console.log(`[award] memberId=${memberId} prevGames=${prevGames} validGames=${validGames} totalGames=${totalGames} alreadyGotPoints=${alreadyGotPoints}`);
    if (totalGames >= minGames && !alreadyGotPoints) {
      await givePoints(pool, memberId, pointsToGive, pointType, validGames, `파티 ${totalGames}판 달성${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersNormal);
      console.log(`[award] gave ${pointsToGive}pts to memberId=${memberId} (accumulated)`);
      if (rookieBonus > 0) {
        await givePoints(pool, memberId, rookieBonus, pointType, 0, `파티 (수습 동반 보너스)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersNormal);
        console.log(`[award] +${rookieBonus} rookie bonus to memberId=${memberId}`);
      }
    } else if (totalGames < minGames && validGames > 0) {
      await givePoints(pool, memberId, 0, pointType, validGames, clip(`파티 ${totalGames}판 누적 (미달)${blameNote(nickname)}${partyLabel(party)}`), givenBy, partyId, 0, null, "party", withMembersNormal);
      console.log(`[award] logged ${validGames} games (under min, total=${totalGames}) for memberId=${memberId}`);
      if (rookieBonus > 0) {
        await givePoints(pool, memberId, rookieBonus, pointType, 0, `파티 (수습 동반 보너스)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersNormal);
        console.log(`[award] +${rookieBonus} rookie bonus (under min) to memberId=${memberId}`);
      }
    } else if (alreadyGotPoints && rookieBonus > 0) {
      await givePoints(pool, memberId, rookieBonus, pointType, 0, `파티 (수습 동반 추가보너스)${partyLabel(party)}`, givenBy, partyId, 0, null, "party", withMembersNormal);
      console.log(`[award] +${rookieBonus} rookie bonus (additional party) to memberId=${memberId}`);
    } else if (validGames === 0 && !alreadyGotPoints && blameNote(nickname)) {
      // 같이 한 판이 하나도 안 잡힌 경우 — 예전엔 아무 기록도 안 남았다. 누구 때문인지 +0으로 남긴다
      await givePoints(pool, memberId, 0, pointType, 0, clip(`파티 적립 안 됨${blameNote(nickname)}${partyLabel(party)}`), givenBy, partyId, 0, null, "party", withMembersNormal);
      console.log(`[award] logged 0pts with reason for memberId=${memberId}`);
    } else {
      console.log(`[award] skip memberId=${memberId}: totalGames=${totalGames} alreadyGotPoints=${alreadyGotPoints}`);
    }
  }
}
