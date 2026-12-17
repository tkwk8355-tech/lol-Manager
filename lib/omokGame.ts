// =============================================================
// 미니게임: 오목 (서버 메모리 상태) — 장기 · 라이어 게임과 같은 구조
// - 방/대국 상태는 서버 프로세스 메모리에 둔다. 서버를 재시작하면 방은 사라진다.
// - 요청이 들어올 때마다 advance()로 시간패 · 이탈패를 따라잡는다.
// - 방에는 흑/백 자리 2개 + 관전자. 대기실(또는 대국이 끝난 뒤)에서 자리에 앉고, 방장이 시작한다.
// - 판이 끝나면 그대로 멈춰 있고, 방장이 '다음 판 시작'을 눌러야 흑백을 바꿔서 시작한다 (첫 판처럼 방장만).
//   그 사이 자리에 앉거나 일어날 수 있다. 방 안에서의 승수는 방이 없어질 때까지 쌓인다.
// - 판돈: 대국 전에 방장이나 대국자가 금액을 정하고, 두 대국자가 모두 동의해야 시작할 수 있다.
// - 준비 완료: 방장이 아닌 대국자가 '준비 완료'를 눌러야 방장이 시작할 수 있다 (판돈이 있으면 준비 = 판돈 동의).
//   방장이 관전 중이면 두 대국자 모두 준비해야 한다. 자리 · 판돈이 바뀌거나 판이 끝나면 준비가 풀린다.
//   시작할 때 DB에서 판돈을 빼고(omokRecord.openOmokGame), 끝나면 정산한다(settleOmokGame).
//   모든 대국은 omok_games에 기록되어 개인 전적 · 승률 순위가 된다.
// =============================================================

import {
  BLACK, MAX_IN_ROOM, OMOK_BET_OPTIONS, OMOK_CELLS, OmokGameError, TURN_MS, WHITE, fiveLine, isDoubleThree, other,
  type Color, type OmokEndReason, type OmokRoomSummary, type OmokRoomView, type OmokStatus, type Stone,
} from "./omokShared";
import { openOmokGame, settleOmokGame, voidOmokGame } from "./omokRecord";

export * from "./omokShared";

const STALE_MS = 15_000; // 이만큼 응답이 없으면 나간 것으로 본다
const ROOM_IDLE_MS = 30 * 60_000;

type Member = { userId: number; nickname: string; lastSeen: number; wins: number };

type Room = {
  id: number;
  name: string;
  hostId: number;
  status: OmokStatus;
  members: Map<number, Member>;
  seats: Record<Color, number | null>;
  board: Stone[];
  moveCount: number;
  lastMove: number | null;
  turn: Color;
  turnEndsAt: number;
  winner: Color | null;
  winLine: number[] | null;
  endReason: OmokEndReason | null;
  updatedAt: number;
  bet: number;
  betAgreed: Set<number>;
  ready: Set<number>; // 준비 완료를 누른 대국자
  starting: boolean; // DB에서 판돈을 빼는 동안 다른 시작 요청을 막는다
  recordId: number | null; // 진행 중인 대국의 omok_games.id
};

type Store = { rooms: Map<number, Room>; nextId: number };
const g = globalThis as unknown as { __omokStore?: Store };
const store: Store = g.__omokStore ?? (g.__omokStore = { rooms: new Map(), nextId: 1 });

const emptyBoard = (): Stone[] => Array.from({ length: OMOK_CELLS }, () => 0 as Stone);
const colorOf = (room: Room, userId: number): Color | null =>
  room.seats[BLACK] === userId ? BLACK : room.seats[WHITE] === userId ? WHITE : null;

const finish = (room: Room, winner: Color | null, reason: OmokEndReason, now: number) => {
  room.status = "done";
  room.winner = winner;
  room.endReason = reason;
  room.turnEndsAt = now;
  room.betAgreed.clear(); // 다음 판은 판돈에 다시 동의해야 한다
  room.ready.clear(); // 다음 판도 다시 준비
  if (winner) {
    const uid = room.seats[winner];
    const m = uid !== null ? room.members.get(uid) : undefined;
    if (m) m.wins++;
  }
  // 기록 · 판돈 정산은 DB에서 따로 (실패해도 게임 진행은 막지 않는다. 정산은 한 번만 된다)
  if (room.recordId !== null) {
    const id = room.recordId;
    room.recordId = null;
    settleOmokGame(id, winner, reason, room.moveCount).catch(err => console.error("[omok] 정산 실패", id, err));
  }
};

const removeMember = (room: Room, userId: number, now: number) => {
  if (!room.members.delete(userId)) return;
  const seat = colorOf(room, userId);
  if (seat) {
    if (room.status === "playing") finish(room, other(seat), "left", now);
    room.seats[seat] = null;
    room.betAgreed.clear();
    room.ready.clear();
  }
  if (room.hostId === userId) {
    const next = room.members.values().next().value as Member | undefined;
    if (next) room.hostId = next.userId;
  }
};

const advance = (room: Room, now: number) => {
  for (const m of [...room.members.values()]) {
    if (now - m.lastSeen > STALE_MS) removeMember(room, m.userId, now);
  }
  if (room.status === "playing" && now >= room.turnEndsAt) finish(room, other(room.turn), "timeout", room.turnEndsAt);
};

const cleanup = (now: number) => {
  for (const room of store.rooms.values()) {
    advance(room, now);
    if (room.members.size === 0 || now - room.updatedAt > ROOM_IDLE_MS) store.rooms.delete(room.id);
  }
};

const getRoom = (roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) throw new OmokGameError("방이 없어요.", 404);
  return room;
};

const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new OmokGameError("방에 참가하지 않았어요.", 404);
  return m;
};

const toView = (room: Room, now: number): OmokRoomView => ({
  id: room.id,
  name: room.name,
  hostId: room.hostId,
  status: room.status,
  board: room.board,
  moveCount: room.moveCount,
  lastMove: room.lastMove,
  turn: room.turn,
  turnEndsAt: room.turnEndsAt,
  seats: room.seats,
  members: [...room.members.values()].map(m => ({ userId: m.userId, nickname: m.nickname, wins: m.wins })),
  winner: room.winner,
  winLine: room.winLine,
  endReason: room.endReason,
  bet: room.bet,
  betAgreed: [...room.betAgreed],
  ready: [...room.ready],
  starting: room.starting,
  serverNow: now,
});

const leaveOtherRooms = (userId: number, keepRoomId: number | null, now: number) => {
  for (const room of store.rooms.values()) {
    if (room.id !== keepRoomId && room.members.has(userId)) {
      removeMember(room, userId, now);
      if (room.members.size === 0) store.rooms.delete(room.id);
    }
  }
};

const beginGame = (room: Room, now: number) => {
  room.board = emptyBoard();
  room.moveCount = 0;
  room.lastMove = null;
  room.turn = BLACK;
  room.turnEndsAt = now + TURN_MS;
  room.winner = null;
  room.winLine = null;
  room.endReason = null;
  room.status = "playing";
};

// ------------------------------ 공개 함수 ------------------------------

export const listRooms = (): OmokRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  return [...store.rooms.values()].map(room => ({
    id: room.id,
    name: room.name,
    status: room.status,
    memberCount: room.members.size,
    hostNickname: room.members.get(room.hostId)?.nickname ?? "",
    black: room.seats[BLACK] !== null ? room.members.get(room.seats[BLACK]!)?.nickname ?? null : null,
    white: room.seats[WHITE] !== null ? room.members.get(room.seats[WHITE]!)?.nickname ?? null : null,
    bet: room.bet,
  })).sort((a, b) => b.id - a.id);
};

export const createRoom = (user: { userId: number; nickname: string }, name: string): OmokRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 오목방`,
    hostId: user.userId,
    status: "lobby",
    members: new Map(),
    seats: { [BLACK]: null, [WHITE]: null } as Record<Color, number | null>,
    board: emptyBoard(),
    moveCount: 0,
    lastMove: null,
    turn: BLACK,
    turnEndsAt: now,
    winner: null,
    winLine: null,
    endReason: null,
    updatedAt: now,
    bet: 0,
    betAgreed: new Set(),
    ready: new Set(),
    starting: false,
    recordId: null,
  };
  store.rooms.set(room.id, room);
  return joinRoom(user, room.id);
};

// 들어오면 빈 자리에 자동으로 앉는다 (둘 다 차 있으면 관전).
export const joinRoom = (user: { userId: number; nickname: string }, roomId: number): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) {
    existing.lastSeen = now;
    return toView(room, now);
  }
  if (room.members.size >= MAX_IN_ROOM) throw new OmokGameError(`방이 꽉 찼어요. (최대 ${MAX_IN_ROOM}명)`, 409);
  room.members.set(user.userId, { userId: user.userId, nickname: user.nickname, lastSeen: now, wins: 0 });
  if (room.status !== "playing" && !room.starting) {
    if (room.seats[BLACK] === null) { room.seats[BLACK] = user.userId; room.betAgreed.clear(); room.ready.clear(); }
    else if (room.seats[WHITE] === null) { room.seats[WHITE] = user.userId; room.betAgreed.clear(); room.ready.clear(); }
  }
  room.updatedAt = now;
  return toView(room, now);
};

export const leaveRoom = (userId: number, roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) return;
  const now = Date.now();
  removeMember(room, userId, now);
  room.updatedAt = now;
  if (room.members.size === 0) store.rooms.delete(room.id);
};

/** 자리 앉기(color) / 일어나기(null). 대국 중에는 못 바꾼다. */
export const sit = (userId: number, roomId: number, color: Color | null): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (room.status === "playing") throw new OmokGameError("대국 중에는 자리를 바꿀 수 없어요.", 409);
  if (room.starting) throw new OmokGameError("대국을 시작하는 중이에요.", 409);
  const mine = colorOf(room, userId);
  if (color === null) {
    if (mine) room.seats[mine] = null;
  } else {
    if (room.seats[color] !== null && room.seats[color] !== userId) throw new OmokGameError("이미 누가 앉아 있어요.", 409);
    if (mine) room.seats[mine] = null;
    room.seats[color] = userId;
  }
  if (mine !== color) { room.betAgreed.clear(); room.ready.clear(); } // 대국자가 바뀌면 판돈 동의 · 준비를 다시 받는다
  room.updatedAt = now;
  return toView(room, now);
};

/** 판돈 정하기 (방장 또는 대국자, 대국 전). 바꾸면 동의는 처음부터 다시 — 정한 대국자는 자동 동의. */
export const setBet = (userId: number, roomId: number, bet: number): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (room.status === "playing" || room.starting) throw new OmokGameError("대국 중에는 판돈을 바꿀 수 없어요.", 409);
  if (room.hostId !== userId && !colorOf(room, userId)) throw new OmokGameError("방장이나 대국자만 판돈을 정할 수 있어요.", 403);
  if (!(OMOK_BET_OPTIONS as readonly number[]).includes(bet)) throw new OmokGameError("고를 수 없는 금액이에요.");
  room.bet = bet;
  room.betAgreed.clear();
  room.ready.clear(); // 판돈이 바뀌면 다시 준비 (준비 = 판돈 동의)
  if (bet > 0 && colorOf(room, userId)) room.betAgreed.add(userId);
  room.updatedAt = now;
  return toView(room, now);
};

/** 판돈 동의 / 동의 취소 (대국자만) */
export const agreeBet = (userId: number, roomId: number, agree: boolean): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (room.status === "playing" || room.starting) throw new OmokGameError("대국 중이에요.", 409);
  if (!colorOf(room, userId)) throw new OmokGameError("대국자만 동의할 수 있어요.", 403);
  if (agree) room.betAgreed.add(userId);
  else { room.betAgreed.delete(userId); room.ready.delete(userId); }
  room.updatedAt = now;
  return toView(room, now);
};

/** 준비 완료 / 준비 취소 (대국자만). 판돈이 있으면 준비 = 판돈 동의 */
export const setReady = (userId: number, roomId: number, ready: boolean): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId).lastSeen = now;
  if (room.status === "playing" || room.starting) throw new OmokGameError("대국 중이에요.", 409);
  if (!colorOf(room, userId)) throw new OmokGameError("자리에 앉아야 준비할 수 있어요.", 403);
  if (ready) {
    room.ready.add(userId);
    if (room.bet > 0) room.betAgreed.add(userId);
  } else {
    room.ready.delete(userId);
    room.betAgreed.delete(userId);
  }
  room.updatedAt = now;
  return toView(room, now);
};

/**
 * 판돈을 빼고 대국 시작. 누르는 사람이 대국자면 자동 동의로 친다.
 * DB를 기다리는 동안 자리가 바뀌거나 방이 없어지면 판을 취소하고 판돈을 돌려준다.
 */
const beginWithBet = async (room: Room, actorId: number) => {
  if (room.starting) throw new OmokGameError("대국을 시작하는 중이에요.", 409);
  const blackId = room.seats[BLACK]!, whiteId = room.seats[WHITE]!;
  const black = room.members.get(blackId), white = room.members.get(whiteId);
  if (!black || !white) throw new OmokGameError("상대가 자리에 없어요.", 409);
  // 시작을 누른 사람 말고 앉아 있는 대국자는 모두 '준비 완료'여야 한다
  const notReady = [black, white].filter(m => m.userId !== actorId && !room.ready.has(m.userId));
  if (notReady.length) {
    throw new OmokGameError(`${notReady.map(m => m.nickname).join(", ")}님이 아직 준비 완료를 누르지 않았어요.`, 409);
  }
  if (room.bet > 0) {
    if (colorOf(room, actorId)) room.betAgreed.add(actorId);
    const waiting = [black, white].filter(m => !room.betAgreed.has(m.userId));
    if (waiting.length) {
      throw new OmokGameError(`판돈 ${room.bet}P에 ${waiting.map(m => m.nickname).join(", ")}님이 아직 동의하지 않았어요.`, 409);
    }
  }
  const bet = room.bet;
  room.starting = true;
  try {
    const recordId = await openOmokGame(
      { userId: black.userId, nickname: black.nickname },
      { userId: white.userId, nickname: white.nickname },
      bet,
    );
    const changed = store.rooms.get(room.id) !== room || room.status === "playing"
      || room.seats[BLACK] !== blackId || room.seats[WHITE] !== whiteId || room.bet !== bet;
    if (changed) {
      await voidOmokGame(recordId, "시작 직전 자리 변경").catch(err => console.error("[omok] 취소 실패", recordId, err));
      throw new OmokGameError("시작하는 사이 자리가 바뀌어서 취소했어요. 판돈은 돌려드렸어요.", 409);
    }
    const now = Date.now();
    beginGame(room, now);
    room.recordId = recordId;
    room.betAgreed.clear();
    room.ready.clear();
    room.updatedAt = now;
  } finally {
    room.starting = false;
  }
};

export const startGame = async (userId: number, roomId: number): Promise<OmokRoomView> => {
  const room = getRoom(roomId);
  advance(room, Date.now());
  if (room.hostId !== userId) throw new OmokGameError("방장만 시작할 수 있어요.", 403);
  if (room.status === "playing") throw new OmokGameError("이미 대국 중이에요.", 409);
  if (room.seats[BLACK] === null || room.seats[WHITE] === null) throw new OmokGameError("흑·백 자리에 두 명이 앉아야 시작할 수 있어요.", 409);
  await beginWithBet(room, userId);
  return toView(room, Date.now());
};

/** 다음 판 시작: 흑백을 바꿔서 시작 (방장만 — 판이 끝났다고 저절로 이어지지 않는다). 판돈이 있으면 둘 다 다시 동의해야 한다. */
export const rematch = async (userId: number, roomId: number): Promise<OmokRoomView> => {
  const room = getRoom(roomId);
  advance(room, Date.now());
  if (room.status !== "done") throw new OmokGameError("대국이 끝난 뒤에 할 수 있어요.", 409);
  if (room.hostId !== userId) throw new OmokGameError("방장만 다음 판을 시작할 수 있어요.", 403);
  if (room.seats[BLACK] === null || room.seats[WHITE] === null) throw new OmokGameError("상대가 자리에 없어요.", 409);
  if (room.starting) throw new OmokGameError("대국을 시작하는 중이에요.", 409);
  const before = room.seats;
  room.seats = { [BLACK]: before[WHITE], [WHITE]: before[BLACK] } as Record<Color, number | null>;
  try {
    await beginWithBet(room, userId);
  } catch (err) {
    // 시작하지 못했으면 자리를 되돌린다 (그 사이 다른 사람이 바꾼 게 아니라면)
    if ((room.status as OmokStatus) !== "playing" && room.seats[BLACK] === before[WHITE] && room.seats[WHITE] === before[BLACK]) room.seats = before;
    throw err;
  }
  return toView(room, Date.now());
};

export const placeStone = (userId: number, roomId: number, idx: number): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  const me = getMember(room, userId);
  me.lastSeen = now;
  if (room.status !== "playing") throw new OmokGameError("대국 중이 아니에요.", 409);
  const color = colorOf(room, userId);
  if (!color) throw new OmokGameError("관전 중에는 둘 수 없어요.", 403);
  if (room.turn !== color) throw new OmokGameError("상대 차례예요.", 409);
  if (!Number.isInteger(idx) || idx < 0 || idx >= OMOK_CELLS) throw new OmokGameError("판 밖이에요.");
  if (room.board[idx] !== 0) throw new OmokGameError("이미 돌이 있어요.", 409);
  if (isDoubleThree(room.board, idx, color)) throw new OmokGameError("쌍삼(3-3)은 둘 수 없어요.", 409);

  room.board[idx] = color;
  room.moveCount++;
  room.lastMove = idx;
  room.updatedAt = now;
  const line = fiveLine(room.board, idx, color);
  if (line) {
    room.winLine = line;
    finish(room, color, "five", now);
  } else if (room.moveCount >= OMOK_CELLS) {
    finish(room, null, "full", now);
  } else {
    room.turn = other(color);
    room.turnEndsAt = now + TURN_MS;
  }
  return toView(room, now);
};

export const resign = (userId: number, roomId: number): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  const color = colorOf(room, userId);
  if (room.status !== "playing" || !color) throw new OmokGameError("대국 중인 사람만 기권할 수 있어요.", 409);
  finish(room, other(color), "resign", now);
  room.updatedAt = now;
  return toView(room, now);
};

/** 0.5초마다: 살아 있다고 알리고 방 상태를 받는다 */
export const syncRoom = (userId: number, roomId: number): OmokRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const me = getMember(room, userId);
  me.lastSeen = now;
  advance(room, now);
  return toView(room, now);
};
