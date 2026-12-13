// =============================================================
// 고스톱 온라인 1대1 (서버 메모리 상태) — 오목 · 장기와 같은 구조
// - 방/판 상태는 서버 프로세스 메모리에 둔다. 서버를 재시작하면 방은 사라진다 (포인트는 끝날 때만 옮겨서 손해 없음).
// - 규칙은 lib/gostopEngine.ts 를 그대로 쓴다. 자리 0 = 엔진의 0번, 자리 1 = 엔진의 1번.
// - 화면에는 보는 사람이 항상 0번이 되게 돌려서 보내고, 상대 손패 · 더미는 -1로 가린다.
// - 한 번 고르는 시간은 GOSTOP_TURN_MS. 넘기면 자동으로 친다 (패 · 뒤집은 패로 먹을 패 · 국진: 컴퓨터 판단 / 고·스톱: 스톱 / 총통: 승리).
// - 판이 끝나면 진 사람 → 이긴 사람으로 '점수 × 0.5P(소수점 버림)'를 옮긴다 (lib/gostopRecord.ts). 나가리는 0.
//   판 중에 나가면 진 걸로: max(7점, 상대가 그 순간 스톱했을 때 점수 — 고 점수 · 흔들기 · 폭탄 · 박 배수 포함).
// - 총통은 시작하자마자 고른다 (시간이 지나면 총통 승리).
// - 두 자리에 앉은 사람(방장 포함)이 모두 '준비 완료'를 누르면 바로 시작한다. 판이 끝나면 다시 둘 다 준비해야 한다. 이긴 사람이 선.
// =============================================================

import {
  aiAction, aiFlipPick, aiGukjin, chooseFlip, chooseGukjin, declare, declareChongtong, newGame, playTurn, stopResult,
  type GsState, type PlayAction, type Side,
} from "./gostopEngine";
import {
  GOSTOP_LEAVE_SCORE, GOSTOP_MAX_IN_ROOM, GOSTOP_MIN_POINTS, GOSTOP_TURN_MS, GostopGameError, gostopPointsFor,
  type GostopRoomSummary, type GostopRoomView, type GostopSettle, type GostopStatus,
} from "./gostopShared";
import { loadPoints, transferPoints } from "./gostopRecord";

export * from "./gostopShared";

const STALE_MS = 15_000;
const ROOM_IDLE_MS = 30 * 60_000;

type Member = { userId: number; nickname: string; lastSeen: number };

type Room = {
  id: number;
  name: string;
  hostId: number;
  status: GostopStatus;
  members: Map<number, Member>;
  seats: [number | null, number | null];
  ready: Set<number>; // 준비 완료를 누른 사람 (앉아 있는 사람만)
  points: Map<number, number | null>;
  game: GsState | null;
  first: Side;
  seq: number;
  turnSeq: number;
  turnEndsAt: number;
  auto: boolean;
  settle: GostopSettle | null;
  starting: boolean;
  updatedAt: number;
};

type Store = { rooms: Map<number, Room>; nextId: number };
const g = globalThis as unknown as { __gostopStore?: Store };
const store: Store = g.__gostopStore ?? (g.__gostopStore = { rooms: new Map(), nextId: 1 });

const seatOf = (room: Room, userId: number): Side | null => (room.seats[0] === userId ? 0 : room.seats[1] === userId ? 1 : null);
const nick = (room: Room, userId: number | null) => (userId === null ? "" : room.members.get(userId)?.nickname ?? "나간 사람");
const touch = (room: Room, now: number) => { room.seq++; room.updatedAt = now; };

const refreshPoints = (room: Room) => {
  const ids = [...room.members.keys()];
  loadPoints(ids)
    .then(map => { for (const [id, p] of map) room.points.set(id, p); room.seq++; })
    .catch(err => console.error("[gostop] 포인트 불러오기 실패", err));
};

// ------------------------------------------------------------ 끝내기 · 정산

const settle = (room: Room, winnerSeat: Side | null, score: number, reason: GostopSettle["reason"], lines: string[], now: number) => {
  room.status = "done";
  room.turnEndsAt = now;
  const amount = winnerSeat === null ? 0 : gostopPointsFor(score);
  room.settle = { winnerSeat, score, paid: 0, reason, lines, pending: amount > 0 };
  if (winnerSeat !== null) room.first = winnerSeat;
  touch(room, now);
  if (amount <= 0 || winnerSeat === null) return;
  const winnerId = room.seats[winnerSeat], loserId = room.seats[winnerSeat === 0 ? 1 : 0];
  if (winnerId === null || loserId === null) { room.settle.pending = false; return; }
  const s = room.settle;
  const detail = reason === "left" ? `상대가 나가서 ${score}점` : `${score}점`;
  transferPoints({ userId: loserId, nickname: nick(room, loserId) }, { userId: winnerId, nickname: nick(room, winnerId) }, amount, detail)
    .then(paid => { s.paid = paid; })
    .catch(err => console.error("[gostop] 정산 실패", err))
    .finally(() => { s.pending = false; room.seq++; refreshPoints(room); });
};

/** 엔진 상태가 끝났으면 정산 */
const checkOver = (room: Room, now: number) => {
  const gs = room.game;
  if (!gs || gs.status !== "over" || room.status !== "playing") return;
  const r = gs.result!;
  if (r.winner === null) settle(room, null, 0, "nagari", r.lines, now);
  else settle(room, r.winner, r.total, "score", r.lines, now);
};

const applyGame = (room: Room, next: GsState, now: number, turn: boolean) => {
  room.game = next;
  if (turn) room.turnSeq++;
  room.turnEndsAt = now + GOSTOP_TURN_MS;
  touch(room, now);
  checkOver(room, now);
};

/** 시간이 지나면 자동으로 친다 */
const autoPlay = (room: Room, now: number) => {
  const gs = room.game;
  if (!gs) return;
  room.auto = true;
  if (gs.status === "play") applyGame(room, playTurn(gs, aiAction(gs)), now, true);
  else if (gs.status === "flippick") applyGame(room, chooseFlip(gs, aiFlipPick(gs)), now, false);
  else if (gs.status === "gukjin") applyGame(room, chooseGukjin(gs, aiGukjin(gs)), now, false);
  else if (gs.status === "gostop") applyGame(room, declare(gs, false), now, false);
  else if (gs.status === "chongtong") applyGame(room, declareChongtong(gs, true), now, false);
};

/** 판 중에 나가면 진 걸로. 남은 사람이 그 순간 스톱한 것처럼 계산하되 최소 GOSTOP_LEAVE_SCORE 점 */
const forfeit = (room: Room, leaverSeat: Side, leaverName: string, now: number) => {
  const gs = room.game;
  const winner: Side = leaverSeat === 0 ? 1 : 0;
  const cur = gs ? stopResult(gs, winner) : { total: 0, lines: [] as string[] };
  const score = Math.max(GOSTOP_LEAVE_SCORE, cur.total);
  const lines = [`${leaverName} 님이 판 중에 나감`, ...cur.lines];
  lines.push(cur.total < GOSTOP_LEAVE_SCORE ? `${cur.total}점 → 최소 ${GOSTOP_LEAVE_SCORE}점으로 계산` : `${score}점으로 계산`);
  settle(room, winner, score, "left", lines, now);
};

const removeMember = (room: Room, userId: number, now: number) => {
  const leaving = room.members.get(userId);
  if (!leaving || !room.members.delete(userId)) return;
  room.ready.delete(userId);
  const seat = seatOf(room, userId);
  if (seat !== null) {
    if (room.status === "playing") forfeit(room, seat, leaving.nickname, now);
    room.seats[seat] = null;
  }
  if (room.hostId === userId) {
    const next = room.members.values().next().value as Member | undefined;
    if (next) room.hostId = next.userId;
  }
  touch(room, now);
};

const advance = (room: Room, now: number) => {
  for (const m of [...room.members.values()]) {
    if (now - m.lastSeen > STALE_MS) removeMember(room, m.userId, now);
  }
  for (let guard = 0; guard < 6 && room.status === "playing" && now >= room.turnEndsAt; guard++) autoPlay(room, room.turnEndsAt);
};

const cleanup = (now: number) => {
  for (const room of store.rooms.values()) {
    advance(room, now);
    if (room.members.size === 0 || now - room.updatedAt > ROOM_IDLE_MS) store.rooms.delete(room.id);
  }
};

const getRoom = (roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) throw new GostopGameError("방이 없어요.", 404);
  return room;
};
const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new GostopGameError("방에 참가하지 않았어요.", 404);
  return m;
};

// ------------------------------------------------------------ 화면용

const HIDDEN = -1;
const flip = (v: Side, s: Side): Side => (v === 0 ? s : (s === 0 ? 1 : 0));

/** 보는 사람이 0번이 되게 돌리고, 보면 안 되는 패를 가린다 */
const viewGame = (gs: GsState, viewSeat: Side, canSeeOwn: boolean): GsState => {
  const s: GsState = JSON.parse(JSON.stringify(gs));
  if (viewSeat === 1) {
    s.p = [s.p[1], s.p[0]];
    s.turn = flip(1, s.turn);
    if (s.last) s.last.side = flip(1, s.last.side);
    const pp: Record<number, Side> = {};
    for (const [m, side] of Object.entries(s.ppeok)) pp[Number(m)] = flip(1, side);
    s.ppeok = pp;
    if (s.result && s.result.winner !== null) s.result.winner = flip(1, s.result.winner);
    if (s.chongtongQueue) s.chongtongQueue = s.chongtongQueue.map(x => flip(1, x));
    if (s.chongtongFirst !== undefined) s.chongtongFirst = flip(1, s.chongtongFirst);
  }
  const over = gs.status === "over";
  s.p[1].hand = over ? s.p[1].hand : s.p[1].hand.map(() => HIDDEN);
  if (!canSeeOwn && !over) s.p[0].hand = s.p[0].hand.map(() => HIDDEN);
  s.deck = s.deck.map(() => HIDDEN);
  if (s.last && s.last.side === 1 && s.last.drawn !== null && !over) s.last.drawn = HIDDEN; // 상대가 가져간 패
  return s;
};

const toView = (room: Room, viewer: number, now: number): GostopRoomView => {
  const mySeat = seatOf(room, viewer);
  const vs: Side = mySeat ?? 0;
  const seatView = (seat: Side) => {
    const id = room.seats[seat];
    return id === null ? null : { userId: id, nickname: nick(room, id), points: room.points.get(id) ?? null };
  };
  const settleView = room.settle && mySeat === 1 && room.settle.winnerSeat !== null
    ? { ...room.settle, winnerSeat: flip(1, room.settle.winnerSeat) }
    : room.settle;
  return {
    id: room.id,
    name: room.name,
    hostId: room.hostId,
    status: room.status,
    seats: [seatView(vs), seatView(vs === 0 ? 1 : 0)],
    mySeat,
    ready: [room.seats[vs] !== null && room.ready.has(room.seats[vs]!), room.seats[vs === 0 ? 1 : 0] !== null && room.ready.has(room.seats[vs === 0 ? 1 : 0]!)],
    members: [...room.members.values()].map(m => ({ userId: m.userId, nickname: m.nickname })),
    game: room.game ? viewGame(room.game, vs, mySeat !== null) : null,
    seq: room.seq,
    turnSeq: room.turnSeq,
    turnEndsAt: room.turnEndsAt,
    auto: room.auto,
    settle: settleView,
    serverNow: now,
  };
};

const leaveOtherRooms = (userId: number, keepRoomId: number | null, now: number) => {
  for (const room of store.rooms.values()) {
    if (room.id !== keepRoomId && room.members.has(userId)) {
      removeMember(room, userId, now);
      if (room.members.size === 0) store.rooms.delete(room.id);
    }
  }
};

// ------------------------------------------------------------ 공개 함수

export const listRooms = (): GostopRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  return [...store.rooms.values()].map(r => ({
    id: r.id, name: r.name, host: nick(r, r.hostId), status: r.status,
    seated: r.seats.filter(s => s !== null).length, memberCount: r.members.size,
    players: r.seats.filter((s): s is number => s !== null).map(id => nick(r, id)),
  }));
};

type User = { userId: number; nickname: string };

export const createRoom = (user: User, name: string): GostopRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 고스톱`,
    hostId: user.userId,
    status: "lobby",
    members: new Map([[user.userId, { ...user, lastSeen: now }]]),
    seats: [user.userId, null],
    ready: new Set(),
    points: new Map(),
    game: null, first: 0, seq: 1, turnSeq: 0, turnEndsAt: now, auto: false, settle: null, starting: false, updatedAt: now,
  };
  store.rooms.set(room.id, room);
  refreshPoints(room);
  return toView(room, user.userId, now);
};

export const joinRoom = (user: User, roomId: number): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) { existing.lastSeen = now; return toView(room, user.userId, now); }
  if (room.members.size >= GOSTOP_MAX_IN_ROOM) throw new GostopGameError("방이 꽉 찼어요.", 409);
  room.members.set(user.userId, { ...user, lastSeen: now });
  if (room.status !== "playing") { // 빈 자리가 있으면 바로 앉힌다
    const empty = room.seats.indexOf(null);
    if (empty >= 0) room.seats[empty] = user.userId;
  }
  touch(room, now);
  refreshPoints(room);
  return toView(room, user.userId, now);
};

export const leaveRoom = (userId: number, roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) return;
  removeMember(room, userId, Date.now());
  if (room.members.size === 0) store.rooms.delete(room.id);
};

export const syncRoom = (userId: number, roomId: number): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  return toView(room, userId, now);
};

/** 자리에 앉기 / 일어나기 (seat null) */
export const sit = (userId: number, roomId: number, seat: Side | null): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId);
  advance(room, now);
  if (room.status === "playing") throw new GostopGameError("판이 끝난 뒤에 자리를 바꿀 수 있어요.", 409);
  const cur = seatOf(room, userId);
  room.ready.delete(userId);
  if (seat === null) { if (cur !== null) room.seats[cur] = null; }
  else {
    if (room.seats[seat] !== null && room.seats[seat] !== userId) throw new GostopGameError("이미 누가 앉아 있어요.", 409);
    if (cur !== null) room.seats[cur] = null;
    room.seats[seat] = userId;
  }
  touch(room, now);
  return toView(room, userId, now);
};

/** 두 자리 모두 준비 완료면 시작 (포인트 확인). 포인트가 모자란 사람은 준비가 풀린다 */
const startGame = async (room: Room, userId: number): Promise<GostopRoomView> => {
  if (room.status === "playing" || room.starting) throw new GostopGameError("이미 진행 중이에요.", 409);
  const [a, b] = room.seats;
  if (a === null || b === null) throw new GostopGameError("두 자리가 다 차야 시작할 수 있어요.", 409);
  room.starting = true;
  try {
    const pts = await loadPoints([a, b]);
    for (const id of [a, b]) {
      const p = pts.get(id) ?? null;
      room.points.set(id, p);
      if (p === null) { room.ready.delete(id); touch(room, Date.now()); throw new GostopGameError(`${nick(room, id)} 님은 클랜원 정보와 연결되지 않아 포인트 고스톱을 칠 수 없어요.`, 409); }
      if (p < GOSTOP_MIN_POINTS) { room.ready.delete(id); touch(room, Date.now()); throw new GostopGameError(`${nick(room, id)} 님 포인트가 부족해요. (${GOSTOP_MIN_POINTS}P 이상 필요)`, 409); }
    }
  } finally {
    room.starting = false;
  }
  // 포인트를 확인하는 동안 자리가 바뀌었거나 이미 시작됐을 수 있다
  if (room.seats[0] !== a || room.seats[1] !== b || (room.status as GostopStatus) === "playing") {
    throw new GostopGameError("자리가 바뀌었어요. 다시 준비해 주세요.", 409);
  }
  if (!room.ready.has(a) || !room.ready.has(b)) return toView(room, userId, Date.now()); // 그 사이 준비를 풀었다
  room.ready.clear();
  room.game = newGame(room.first);
  room.status = "playing";
  room.settle = null;
  room.auto = false;
  room.turnSeq++;
  room.turnEndsAt = Date.now() + GOSTOP_TURN_MS;
  touch(room, Date.now());
  return toView(room, userId, Date.now());
};

/** 준비 완료 / 준비 취소. 두 자리 모두 준비되면 바로 시작한다 */
export const setReady = async (userId: number, roomId: number, ready: boolean): Promise<GostopRoomView> => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  if (room.status === "playing") throw new GostopGameError("이미 진행 중이에요.", 409);
  if (seatOf(room, userId) === null) throw new GostopGameError("자리에 앉아야 준비할 수 있어요.", 409);
  if (ready) room.ready.add(userId); else room.ready.delete(userId);
  touch(room, now);
  const [a, b] = room.seats;
  if (ready && a !== null && b !== null && room.ready.has(a) && room.ready.has(b) && !room.starting) {
    return startGame(room, userId);
  }
  return toView(room, userId, now);
};

const myTurnGame = (room: Room, userId: number) => {
  if (room.status !== "playing" || !room.game) throw new GostopGameError("판이 진행 중이 아니에요.", 409);
  const seat = seatOf(room, userId);
  if (seat === null) throw new GostopGameError("구경 중이에요.", 403);
  if (room.game.turn !== seat) throw new GostopGameError("내 차례가 아니에요.", 409);
  return room.game;
};

export const play = (userId: number, roomId: number, action: PlayAction): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const gs = myTurnGame(room, userId);
  if (gs.status !== "play") throw new GostopGameError("지금은 패를 낼 수 없어요.", 409);
  const next = playTurn(gs, action);
  if (next === gs) throw new GostopGameError("그 패는 낼 수 없어요.");
  room.auto = false;
  applyGame(room, next, now, true);
  return toView(room, userId, now);
};

/** 뒤집은 패가 바닥 같은 달 2장과 맞았을 때 먹을 패 고르기 */
export const pickFlip = (userId: number, roomId: number, pick: number): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const gs = myTurnGame(room, userId);
  if (gs.status !== "flippick" || !gs.pending?.matches.includes(pick)) throw new GostopGameError("지금은 그 패를 고를 수 없어요.", 409);
  room.auto = false;
  applyGame(room, chooseFlip(gs, pick), now, false);
  return toView(room, userId, now);
};

export const pickGukjin = (userId: number, roomId: number, asPi: boolean): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const gs = myTurnGame(room, userId);
  if (gs.status !== "gukjin") throw new GostopGameError("지금은 고를 수 없어요.", 409);
  room.auto = false;
  applyGame(room, chooseGukjin(gs, asPi), now, false);
  return toView(room, userId, now);
};

/** 총통: win = 10점으로 바로 이기기, 아니면 계속 치기 */
export const chongtong = (userId: number, roomId: number, win: boolean): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const gs = myTurnGame(room, userId);
  if (gs.status !== "chongtong") throw new GostopGameError("지금은 총통을 고를 수 없어요.", 409);
  room.auto = false;
  applyGame(room, declareChongtong(gs, win), now, false);
  return toView(room, userId, now);
};

export const goStop = (userId: number, roomId: number, go: boolean): GostopRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const gs = myTurnGame(room, userId);
  if (gs.status !== "gostop") throw new GostopGameError("지금은 고/스톱을 고를 수 없어요.", 409);
  room.auto = false;
  applyGame(room, declare(gs, go), now, false);
  return toView(room, userId, now);
};
