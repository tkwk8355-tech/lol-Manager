// =============================================================
// 미니게임: 장기 (서버 메모리 상태) — 오목과 같은 구조
// - 방/대국 상태는 서버 프로세스 메모리에 둔다. 서버를 재시작하면 방은 사라진다.
// - 요청이 들어올 때마다 advance()로 상차림 시간 · 시간패 · 이탈패를 따라잡는다.
// - 방에는 초/한 자리 2개 + 관전자. 방장이 시작하면 먼저 상차림(setup)을 고르고, 둘 다 고르면 대국(playing).
// - '한 판 더'는 방장이 누르고 초한을 바꿔서 시작한다. 방 안에서의 승수는 방이 없어질 때까지 쌓인다.
// - 판돈: 오목과 똑같다. 두 대국자가 모두 동의해야 시작되고, 시작할 때 빼서 끝나면 정산한다.
// - 준비 완료: 오목과 똑같다. 방장이 아닌 대국자가 '준비 완료'를 눌러야 방장이 시작('한 판 더' 포함)할 수 있다.
// =============================================================

import {
  CHO, DEFAULT_FORMATION, HAN, JANGGI_BET_OPTIONS, JANGGI_CELLS, JanggiGameError, MAX_IN_ROOM, MAX_MOVES, SETUP_MS, TURN_MS,
  applyMove, hasAnyLegalMove, initialBoard, isFormation, isInCheck, legalMovesFrom, materialScore, other, sideOf,
  type Formation, type JanggiEndReason, type JanggiRoomSummary, type JanggiRoomView, type JanggiStatus, type Piece, type Side,
} from "./janggiShared";
import { openJanggiGame, settleJanggiGame, voidJanggiGame } from "./janggiRecord";

export * from "./janggiShared";

const STALE_MS = 15_000;
const ROOM_IDLE_MS = 30 * 60_000;

type Member = { userId: number; nickname: string; lastSeen: number; wins: number };

type Room = {
  id: number;
  name: string;
  hostId: number;
  status: JanggiStatus;
  members: Map<number, Member>;
  seats: Record<Side, number | null>;
  board: Piece[];
  moveCount: number;
  lastMove: { from: number; to: number } | null;
  turn: Side;
  turnEndsAt: number;
  setupEndsAt: number;
  formations: Record<Side, Formation | null>;
  inCheck: Side | null;
  winner: Side | null;
  endReason: JanggiEndReason | null;
  updatedAt: number;
  bet: number;
  betAgreed: Set<number>;
  ready: Set<number>; // 준비 완료를 누른 대국자
  starting: boolean;
  recordId: number | null;
};

type Store = { rooms: Map<number, Room>; nextId: number };
const g = globalThis as unknown as { __janggiStore?: Store };
const store: Store = g.__janggiStore ?? (g.__janggiStore = { rooms: new Map(), nextId: 1 });

const noFormations = () => ({ [CHO]: null, [HAN]: null }) as Record<Side, Formation | null>;
const sideOfUser = (room: Room, userId: number): Side | null =>
  room.seats[CHO] === userId ? CHO : room.seats[HAN] === userId ? HAN : null;
const inGame = (room: Room) => room.status === "setup" || room.status === "playing";

const finish = (room: Room, winner: Side | null, reason: JanggiEndReason, now: number) => {
  room.status = "done";
  room.winner = winner;
  room.endReason = reason;
  room.turnEndsAt = now;
  room.betAgreed.clear();
  room.ready.clear();
  if (winner) {
    const uid = room.seats[winner];
    const m = uid !== null ? room.members.get(uid) : undefined;
    if (m) m.wins++;
  }
  if (room.recordId !== null) {
    const id = room.recordId;
    room.recordId = null;
    settleJanggiGame(id, winner, reason, room.moveCount, room.formations)
      .catch(err => console.error("[janggi] 정산 실패", id, err));
  }
};

const startPlaying = (room: Room, now: number) => {
  room.formations[CHO] ??= DEFAULT_FORMATION;
  room.formations[HAN] ??= DEFAULT_FORMATION;
  room.board = initialBoard(room.formations[CHO]!, room.formations[HAN]!);
  room.status = "playing";
  room.turn = CHO;
  room.turnEndsAt = now + TURN_MS;
  room.inCheck = null;
};

const removeMember = (room: Room, userId: number, now: number) => {
  if (!room.members.delete(userId)) return;
  const seat = sideOfUser(room, userId);
  if (seat) {
    if (inGame(room)) finish(room, other(seat), "left", now);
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
  if (room.status === "setup" && now >= room.setupEndsAt) startPlaying(room, room.setupEndsAt);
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
  if (!room) throw new JanggiGameError("방이 없어요.", 404);
  return room;
};

const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new JanggiGameError("방에 참가하지 않았어요.", 404);
  return m;
};

const toView = (room: Room, now: number): JanggiRoomView => ({
  id: room.id,
  name: room.name,
  hostId: room.hostId,
  status: room.status,
  board: room.board,
  moveCount: room.moveCount,
  lastMove: room.lastMove,
  turn: room.turn,
  turnEndsAt: room.turnEndsAt,
  setupEndsAt: room.setupEndsAt,
  formationDone: { [CHO]: room.formations[CHO] !== null, [HAN]: room.formations[HAN] !== null } as Record<Side, boolean>,
  formations: room.status === "setup" ? noFormations() : room.formations,
  inCheck: room.inCheck,
  seats: room.seats,
  members: [...room.members.values()].map(m => ({ userId: m.userId, nickname: m.nickname, wins: m.wins })),
  winner: room.winner,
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

/** 판돈을 뺀 직후: 상차림 고르기부터 시작 */
const beginSetup = (room: Room, now: number) => {
  room.board = initialBoard(DEFAULT_FORMATION, DEFAULT_FORMATION);
  room.moveCount = 0;
  room.lastMove = null;
  room.turn = CHO;
  room.formations = noFormations();
  room.setupEndsAt = now + SETUP_MS;
  room.turnEndsAt = now;
  room.inCheck = null;
  room.winner = null;
  room.endReason = null;
  room.status = "setup";
};

// ------------------------------ 공개 함수 ------------------------------

export const listRooms = (): JanggiRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  const nick = (room: Room, uid: number | null) => (uid !== null ? room.members.get(uid)?.nickname ?? null : null);
  return [...store.rooms.values()].map(room => ({
    id: room.id,
    name: room.name,
    status: room.status,
    memberCount: room.members.size,
    hostNickname: room.members.get(room.hostId)?.nickname ?? "",
    cho: nick(room, room.seats[CHO]),
    han: nick(room, room.seats[HAN]),
    bet: room.bet,
  })).sort((a, b) => b.id - a.id);
};

export const createRoom = (user: { userId: number; nickname: string }, name: string): JanggiRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 장기방`,
    hostId: user.userId,
    status: "lobby",
    members: new Map(),
    seats: { [CHO]: null, [HAN]: null } as Record<Side, number | null>,
    board: initialBoard(DEFAULT_FORMATION, DEFAULT_FORMATION),
    moveCount: 0,
    lastMove: null,
    turn: CHO,
    turnEndsAt: now,
    setupEndsAt: now,
    formations: noFormations(),
    inCheck: null,
    winner: null,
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

export const joinRoom = (user: { userId: number; nickname: string }, roomId: number): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) {
    existing.lastSeen = now;
    return toView(room, now);
  }
  if (room.members.size >= MAX_IN_ROOM) throw new JanggiGameError(`방이 꽉 찼어요. (최대 ${MAX_IN_ROOM}명)`, 409);
  room.members.set(user.userId, { userId: user.userId, nickname: user.nickname, lastSeen: now, wins: 0 });
  if (!inGame(room) && !room.starting) {
    if (room.seats[CHO] === null) { room.seats[CHO] = user.userId; room.betAgreed.clear(); room.ready.clear(); }
    else if (room.seats[HAN] === null) { room.seats[HAN] = user.userId; room.betAgreed.clear(); room.ready.clear(); }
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

export const sit = (userId: number, roomId: number, side: Side | null): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (inGame(room)) throw new JanggiGameError("대국 중에는 자리를 바꿀 수 없어요.", 409);
  if (room.starting) throw new JanggiGameError("대국을 시작하는 중이에요.", 409);
  const mine = sideOfUser(room, userId);
  if (side === null) {
    if (mine) room.seats[mine] = null;
  } else {
    if (room.seats[side] !== null && room.seats[side] !== userId) throw new JanggiGameError("이미 누가 앉아 있어요.", 409);
    if (mine) room.seats[mine] = null;
    room.seats[side] = userId;
  }
  if (mine !== side) { room.betAgreed.clear(); room.ready.clear(); }
  room.updatedAt = now;
  return toView(room, now);
};

export const setBet = (userId: number, roomId: number, bet: number): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (inGame(room) || room.starting) throw new JanggiGameError("대국 중에는 판돈을 바꿀 수 없어요.", 409);
  if (room.hostId !== userId && !sideOfUser(room, userId)) throw new JanggiGameError("방장이나 대국자만 판돈을 정할 수 있어요.", 403);
  if (!(JANGGI_BET_OPTIONS as readonly number[]).includes(bet)) throw new JanggiGameError("고를 수 없는 금액이에요.");
  room.bet = bet;
  room.betAgreed.clear();
  room.ready.clear(); // 판돈이 바뀌면 다시 준비 (준비 = 판돈 동의)
  if (bet > 0 && sideOfUser(room, userId)) room.betAgreed.add(userId);
  room.updatedAt = now;
  return toView(room, now);
};

export const agreeBet = (userId: number, roomId: number, agree: boolean): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId);
  if (inGame(room) || room.starting) throw new JanggiGameError("대국 중이에요.", 409);
  if (!sideOfUser(room, userId)) throw new JanggiGameError("대국자만 동의할 수 있어요.", 403);
  if (agree) room.betAgreed.add(userId);
  else { room.betAgreed.delete(userId); room.ready.delete(userId); }
  room.updatedAt = now;
  return toView(room, now);
};

/** 준비 완료 / 준비 취소 (대국자만). 판돈이 있으면 준비 = 판돈 동의 */
export const setReady = (userId: number, roomId: number, ready: boolean): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId).lastSeen = now;
  if (inGame(room) || room.starting) throw new JanggiGameError("대국 중이에요.", 409);
  if (!sideOfUser(room, userId)) throw new JanggiGameError("자리에 앉아야 준비할 수 있어요.", 403);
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

const beginWithBet = async (room: Room, actorId: number) => {
  if (room.starting) throw new JanggiGameError("대국을 시작하는 중이에요.", 409);
  const choId = room.seats[CHO]!, hanId = room.seats[HAN]!;
  const cho = room.members.get(choId), han = room.members.get(hanId);
  if (!cho || !han) throw new JanggiGameError("상대가 자리에 없어요.", 409);
  // 시작을 누른 사람 말고 앉아 있는 대국자는 모두 '준비 완료'여야 한다
  const notReady = [cho, han].filter(m => m.userId !== actorId && !room.ready.has(m.userId));
  if (notReady.length) {
    throw new JanggiGameError(`${notReady.map(m => m.nickname).join(", ")}님이 아직 준비 완료를 누르지 않았어요.`, 409);
  }
  if (room.bet > 0) {
    if (sideOfUser(room, actorId)) room.betAgreed.add(actorId);
    const waiting = [cho, han].filter(m => !room.betAgreed.has(m.userId));
    if (waiting.length) {
      throw new JanggiGameError(`판돈 ${room.bet}P에 ${waiting.map(m => m.nickname).join(", ")}님이 아직 동의하지 않았어요.`, 409);
    }
  }
  const bet = room.bet;
  room.starting = true;
  try {
    const recordId = await openJanggiGame(
      { userId: cho.userId, nickname: cho.nickname },
      { userId: han.userId, nickname: han.nickname },
      bet,
    );
    const changed = store.rooms.get(room.id) !== room || inGame(room)
      || room.seats[CHO] !== choId || room.seats[HAN] !== hanId || room.bet !== bet;
    if (changed) {
      await voidJanggiGame(recordId, "시작 직전 자리 변경").catch(err => console.error("[janggi] 취소 실패", recordId, err));
      throw new JanggiGameError("시작하는 사이 자리가 바뀌어서 취소했어요. 판돈은 돌려드렸어요.", 409);
    }
    const now = Date.now();
    beginSetup(room, now);
    room.recordId = recordId;
    room.betAgreed.clear();
    room.ready.clear();
    room.updatedAt = now;
  } finally {
    room.starting = false;
  }
};

export const startGame = async (userId: number, roomId: number): Promise<JanggiRoomView> => {
  const room = getRoom(roomId);
  advance(room, Date.now());
  if (room.hostId !== userId) throw new JanggiGameError("방장만 시작할 수 있어요.", 403);
  if (inGame(room)) throw new JanggiGameError("이미 대국 중이에요.", 409);
  if (room.seats[CHO] === null || room.seats[HAN] === null) throw new JanggiGameError("초·한 자리에 두 명이 앉아야 시작할 수 있어요.", 409);
  await beginWithBet(room, userId);
  return toView(room, Date.now());
};

/** 한 판 더 (방장만): 초한을 바꿔서 시작. 상대 대국자가 다시 준비 완료를 눌러야 하고, 판돈이 있으면 그게 곧 동의다. */
export const rematch = async (userId: number, roomId: number): Promise<JanggiRoomView> => {
  const room = getRoom(roomId);
  advance(room, Date.now());
  if (room.status !== "done") throw new JanggiGameError("대국이 끝난 뒤에 할 수 있어요.", 409);
  if (room.hostId !== userId) throw new JanggiGameError("방장만 다음 판을 시작할 수 있어요.", 403);
  if (room.seats[CHO] === null || room.seats[HAN] === null) throw new JanggiGameError("상대가 자리에 없어요.", 409);
  if (room.starting) throw new JanggiGameError("대국을 시작하는 중이에요.", 409);
  const before = room.seats;
  room.seats = { [CHO]: before[HAN], [HAN]: before[CHO] } as Record<Side, number | null>;
  try {
    await beginWithBet(room, userId);
  } catch (err) {
    if (!inGame(room) && room.seats[CHO] === before[HAN] && room.seats[HAN] === before[CHO]) room.seats = before;
    throw err;
  }
  return toView(room, Date.now());
};

/** 상차림 고르기. 상대가 아직 안 골랐으면 바꿀 수 있다. 둘 다 고르면 바로 대국 시작. */
export const chooseFormation = (userId: number, roomId: number, formation: unknown): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  getMember(room, userId).lastSeen = now;
  if (room.status !== "setup") throw new JanggiGameError("상차림을 고르는 시간이 아니에요.", 409);
  const side = sideOfUser(room, userId);
  if (!side) throw new JanggiGameError("대국자만 고를 수 있어요.", 403);
  if (!isFormation(formation)) throw new JanggiGameError("없는 상차림이에요.");
  room.formations[side] = formation;
  if (room.formations[other(side)] !== null) startPlaying(room, now);
  room.updatedAt = now;
  return toView(room, now);
};

export const movePiece = (userId: number, roomId: number, from: number, to: number): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  const me = getMember(room, userId);
  me.lastSeen = now;
  if (room.status !== "playing") throw new JanggiGameError("대국 중이 아니에요.", 409);
  const side = sideOfUser(room, userId);
  if (!side) throw new JanggiGameError("관전 중에는 둘 수 없어요.", 403);
  if (room.turn !== side) throw new JanggiGameError("상대 차례예요.", 409);
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < JANGGI_CELLS;
  if (!valid(from) || !valid(to)) throw new JanggiGameError("판 밖이에요.");
  if (sideOf(room.board[from]) !== side) throw new JanggiGameError("내 기물이 아니에요.", 409);
  if (!legalMovesFrom(room.board, from).includes(to)) {
    throw new JanggiGameError(isInCheck(room.board, side) ? "장군을 받고 있어요. 궁을 지켜야 해요." : "거기로는 갈 수 없어요.", 409);
  }

  room.board = applyMove(room.board, from, to);
  room.moveCount++;
  room.lastMove = { from, to };
  room.updatedAt = now;
  const opp = other(side);
  const checked = isInCheck(room.board, opp);
  room.inCheck = checked ? opp : null;
  if (!hasAnyLegalMove(room.board, opp)) {
    finish(room, checked ? side : null, checked ? "checkmate" : "stalemate", now);
  } else if (room.moveCount >= MAX_MOVES) {
    // 한에 덤 1.5가 있어서 비기는 일은 없다
    finish(room, materialScore(room.board, CHO) > materialScore(room.board, HAN) ? CHO : HAN, "limit", now);
  } else {
    room.turn = opp;
    room.turnEndsAt = now + TURN_MS;
  }
  return toView(room, now);
};

export const resign = (userId: number, roomId: number): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  const side = sideOfUser(room, userId);
  if (!inGame(room) || !side) throw new JanggiGameError("대국 중인 사람만 기권할 수 있어요.", 409);
  finish(room, other(side), "resign", now);
  room.updatedAt = now;
  return toView(room, now);
};

export const syncRoom = (userId: number, roomId: number): JanggiRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const me = getMember(room, userId);
  me.lastSeen = now;
  advance(room, now);
  return toView(room, now);
};
