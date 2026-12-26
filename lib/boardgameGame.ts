// =============================================================
// 미니게임: 보드게임 방 (서버 메모리 상태) — 끝말잇기 · 라이어 게임과 같은 구조
// - 방을 만들 때 어떤 보드게임을 할지 고른다 (스플렌더 · 정글 포커 · 도둑 잡기 · 지구 한 바퀴). 방/게임 상태는 서버 메모리에 둔다.
// - 요청이 들어올 때마다 advance()로 시간 초과 · 나간 사람을 따라잡는다.
// - 방장을 뺀 모두가 '준비 완료'를 눌러야 방장이 시작할 수 있다. 게임이 끝나면 다음 판도 다시 준비한다.
// - 스플렌더: 한 차례 90초. 넘기면 자동으로 차례를 넘긴다(토큰 돌려주기 중이면 자동으로 돌려준다).
// - 정글 포커: 건네기 60초 · 답하기 45초. 넘기면 아무 카드나 사실대로 건네거나 아무거나 맞힌다 (lib/jungleEngine.ts).
// - 도둑 잡기: 한 차례 90초 · 반박 카드 고르기 30초(그동안 차례 시간은 멈춘다). 넘기면 차례를 넘기거나 아무 카드나 보여 준다 (lib/mysteryEngine.ts).
// - 지구 한 바퀴: 굴리기 40초 · 고르기 30초 · 돈 마련하기 60초. 넘기면 대신 굴리거나 안 한 것으로 한다 (lib/landEngine.ts).
// - 클랜 포인트와는 상관없다.
// =============================================================

import {
  BoardgameError, CHAT_MAX_LEN, DISCARD_MIN_MS, TURN_MS, boardGameInfo, isBoardGameId,
  type BoardGameId, type BoardgameChat, type BoardgameEndReason, type BoardgameRoomSummary, type BoardgameRoomView, type BoardgameStatus,
} from "./boardgameShared";
import {
  buyCard, createSplendor, discardToken, passTurn, pointsOf, removePlayer, reserveCard, takeTokens, timeoutTurn, toSplendorView, turnUserOf,
  type MoveResult, type SplendorState,
} from "./splendorEngine";
import { GEMS, TOKEN_COLORS, type Gem, type Tier, type TokenColor } from "./splendorShared";
import * as Jungle from "./jungleEngine";
import { JUNGLE_GIVE_MS, JUNGLE_LOSE_COUNT, JUNGLE_RESPOND_MS } from "./jungleShared";
import * as Mystery from "./mysteryEngine";
import { MYSTERY_AFTER_MS, MYSTERY_SHOW_MS, MYSTERY_TURN_MS, cardName } from "./mysteryShared";
import * as Land from "./landEngine";
import { LAND_ROUNDS, START_CASH, worthOf } from "./landShared";

export * from "./boardgameShared";

const STALE_MS = 15_000; // 이만큼 응답이 없으면 나간 것으로 본다
const ROOM_IDLE_MS = 40 * 60_000;
const MAX_CHAT = 150;
const CHAT_GAP_MS = 400;

type Member = { userId: number; nickname: string; lastSeen: number; ready: boolean; lastChatAt: number };

type Room = {
  id: number;
  name: string;
  game: BoardGameId;
  hostId: number;
  status: BoardgameStatus;
  members: Map<number, Member>;
  players: number[]; // 이번 판 참가자 (게임 중에 들어오면 구경)
  splendor: SplendorState | null;
  jungle: Jungle.JungleState | null;
  mystery: Mystery.MysteryState | null;
  land: Land.LandState | null;
  mysteryTurn: number; // 도둑 잡기: 마지막으로 시간을 잰 차례
  mysteryLeft: number; // 도둑 잡기: 반박이 시작될 때 남아 있던 차례 시간
  turnEndsAt: number;
  turnMs: number;
  seenTurn: number; // 마지막으로 제한 시간을 잰 차례 번호
  endReason: BoardgameEndReason | null;
  chat: BoardgameChat[];
  nextChatId: number;
  updatedAt: number;
};

type Store = { rooms: Map<number, Room>; nextId: number };
const g = globalThis as unknown as { __boardgameStore?: Store };
const store: Store = g.__boardgameStore ?? (g.__boardgameStore = { rooms: new Map(), nextId: 1 });

const nick = (room: Room, userId: number | null) => (userId === null ? "" : room.members.get(userId)?.nickname ?? "나간 사람");
const maxOf = (room: Room) => boardGameInfo(room.game).max;
const minOf = (room: Room) => boardGameInfo(room.game).min;

const say = (room: Room, text: string, kind: BoardgameChat["kind"] = "system", from?: { userId: number; nickname: string }) => {
  room.chat.push({ id: room.nextChatId++, userId: from?.userId ?? null, nickname: from?.nickname ?? "", text, at: Date.now(), kind });
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
};

// ------------------------------------------------------------ 진행

const endMatch = (room: Room, reason: BoardgameEndReason) => {
  room.status = "done";
  room.endReason = reason;
  for (const m of room.members.values()) m.ready = false; // 다음 판도 다시 준비
  const s = room.splendor;
  if (reason === "tooFew") { say(room, "사람이 너무 적어져서 게임이 끝났어요."); return; }
  const my = room.game === "mystery" ? room.mystery : null;
  if (my) {
    const { person, tool, place } = my.solution;
    if (my.winner !== null) say(room, `🏆 ${nick(room, my.winner)} 님 승리!${my.winReason === "last" ? " (마지막까지 남은 탐정)" : ""}`);
    say(room, `정답: ${cardName(person)} · ${cardName(tool)} · ${cardName(place)}`);
    return;
  }
  const l = room.game === "land" ? room.land : null;
  if (l) {
    const top = l.winners.map(id => nick(room, id)).join(", ");
    say(room, l.endBy === "last" ? `🏆 마지막까지 남은 ${top} 님 승리!` : `🏆 ${LAND_ROUNDS}라운드 끝! ${top} 님 승리! (재산 ${worthOf(l.lands, l.winners[0], l.players[l.winners[0]].cash)}만)`);
    return;
  }
  const j = room.game === "jungle" ? room.jungle : null;
  if (j && j.loser !== null) {
    const winners = j.order.filter(id => id !== j.loser && !j.players[id].gone);
    say(room, `💀 ${nick(room, j.loser)} 님 패배! ${j.loseReason === "empty" ? "(건넬 카드가 없음)" : `(같은 몬스터 ${JUNGLE_LOSE_COUNT}장)`} · 🏆 ${winners.map(id => nick(room, id)).join(", ")} 님 승리!`);
    return;
  }
  if (room.game === "splendor" && s && s.winners.length) {
    const top = s.players[s.winners[0]];
    say(room, `🏆 ${s.winners.map(id => nick(room, id)).join(", ")} 님 승리! (${pointsOf(top)}점 · 카드 ${top.cards.length}장)`);
  }
};

/** 행동 결과를 진행 기록에 남기고, 차례가 바뀌었으면 제한 시간을 다시 잰다 */
const afterMove = (room: Room, actorId: number, result: MoveResult | null, now: number) => {
  if (room.game === "jungle") { afterJungle(room, actorId, result, now); return; }
  if (room.game === "mystery") { afterMystery(room, actorId, result, now); return; }
  if (room.game === "land") { afterLand(room, actorId, result, now); return; }
  const s = room.splendor;
  if (!s) return;
  if (result) {
    say(room, result.text, "move", { userId: actorId, nickname: nick(room, actorId) });
    for (const n of result.notes) say(room, `${nick(room, actorId)} 님 ${n}`);
  }
  if (s.over) { endMatch(room, "finished"); return; }
  if (s.turnCount !== room.seenTurn) {
    room.seenTurn = s.turnCount;
    room.turnMs = TURN_MS;
    room.turnEndsAt = now + TURN_MS;
  } else if (s.phase === "discard" && room.turnEndsAt - now < DISCARD_MIN_MS) {
    room.turnMs = DISCARD_MIN_MS;
    room.turnEndsAt = now + DISCARD_MIN_MS;
  }
};

/** 정글 포커: 기록 남기고, 행동이 하나 끝날 때마다(건네기 · 넘기기 · 맞히기) 제한 시간을 다시 잰다 */
const jungleMs = (j: Jungle.JungleState) => (j.phase === "give" ? JUNGLE_GIVE_MS : JUNGLE_RESPOND_MS);
const afterJungle = (room: Room, actorId: number, result: MoveResult | null, now: number) => {
  const j = room.jungle;
  if (!j) return;
  if (result) {
    say(room, result.text, "move", { userId: actorId, nickname: nick(room, actorId) });
    for (const n of result.notes) say(room, n);
  }
  if (j.over) { endMatch(room, j.loser === null ? "tooFew" : "finished"); return; }
  if (j.turnCount !== room.seenTurn) {
    room.seenTurn = j.turnCount;
    room.turnMs = jungleMs(j);
    room.turnEndsAt = now + room.turnMs;
  }
};

/** 도둑 잡기: 차례 시간은 사람이 바뀔 때만 새로 재고, 반박을 고르는 동안은 멈춰 둔다 */
const afterMystery = (room: Room, actorId: number, result: MoveResult | null, now: number) => {
  const m = room.mystery;
  if (!m) return;
  if (result) {
    say(room, result.text, "move", { userId: actorId, nickname: nick(room, actorId) });
    for (const n of result.notes) say(room, n);
  }
  if (m.over) { endMatch(room, m.winner === null ? "tooFew" : "finished"); return; }
  if (m.turnCount === room.seenTurn) return;
  const wasShowing = room.turnMs === MYSTERY_SHOW_MS;
  room.seenTurn = m.turnCount;
  if (m.turnNo !== room.mysteryTurn) {
    room.mysteryTurn = m.turnNo;
    room.turnMs = MYSTERY_TURN_MS;
    room.turnEndsAt = now + MYSTERY_TURN_MS;
    return;
  }
  if (!wasShowing) room.mysteryLeft = Math.max(0, room.turnEndsAt - now);
  if (m.phase === "show") {
    room.turnMs = MYSTERY_SHOW_MS;
    room.turnEndsAt = now + MYSTERY_SHOW_MS;
  } else {
    room.turnMs = MYSTERY_TURN_MS;
    room.turnEndsAt = now + Math.max(room.mysteryLeft, MYSTERY_AFTER_MS);
  }
};

/** 지구 한 바퀴: 할 일이 바뀔 때마다 제한 시간을 다시 재고, 말이 움직이는 시간은 더해 준다 */
const afterLand = (room: Room, actorId: number, result: MoveResult | null, now: number) => {
  const l = room.land;
  if (!l) return;
  if (result) {
    say(room, result.text, "move", { userId: actorId, nickname: nick(room, actorId) });
    for (const n of result.notes) say(room, n);
  }
  if (l.over) { endMatch(room, "finished"); return; }
  if (l.turnCount === room.seenTurn) return;
  room.seenTurn = l.turnCount;
  room.turnMs = Land.phaseMs(l);
  room.turnEndsAt = now + room.turnMs + l.animMs;
};

const removeMember = (room: Room, userId: number, now: number) => {
  const m = room.members.get(userId);
  if (!m) return;
  room.members.delete(userId);
  const s = room.splendor;
  const j = room.jungle;
  const my = room.mystery;
  if (room.status === "playing" && room.game === "mystery" && my && my.players[userId] && !my.players[userId].gone) {
    say(room, `${m.nickname} 님이 게임 중에 나갔어요. (가졌던 카드는 모두에게 공개해요)`);
    const { tooFew, notes } = Mystery.removePlayer(my, userId);
    for (const n of notes) say(room, n);
    if (tooFew) endMatch(room, "tooFew");
    else afterMystery(room, userId, null, now);
  } else if (room.status === "playing" && room.game === "land" && room.land?.players[userId] && !room.land.players[userId].out) {
    say(room, `${m.nickname} 님이 게임 중에 나갔어요. (가졌던 나라는 다시 빈 땅이 돼요)`);
    Land.removePlayer(room.land, userId);
    afterLand(room, userId, null, now);
  } else if (room.status === "playing" && room.game === "jungle" && j && room.players.includes(userId)) {
    say(room, `${m.nickname} 님이 게임 중에 나갔어요. (손패는 버려요)`);
    const tooFew = Jungle.removePlayer(j, userId);
    if (tooFew) endMatch(room, "tooFew");
    else afterJungle(room, userId, null, now);
  } else if (room.status === "playing" && room.game === "splendor" && s && room.players.includes(userId)) {
    say(room, `${m.nickname} 님이 게임 중에 나갔어요. (토큰은 은행으로, 찜한 카드는 버려요)`);
    const tooFew = removePlayer(s, userId);
    if (tooFew) endMatch(room, "tooFew");
    else afterMove(room, userId, null, now);
  } else {
    say(room, `${m.nickname} 님이 나갔어요.`);
  }
  if (room.hostId === userId) {
    const next = room.members.values().next().value as Member | undefined;
    if (next) { room.hostId = next.userId; say(room, `이제 ${next.nickname} 님이 방장이에요.`); }
  }
  room.updatedAt = now;
};

const advance = (room: Room, now: number) => {
  for (const m of [...room.members.values()]) {
    if (now - m.lastSeen > STALE_MS) removeMember(room, m.userId, now);
  }
  for (let guard = 0; guard < 10; guard++) {
    if (room.game === "mystery") {
      const my = room.mystery;
      if (room.status !== "playing" || !my || my.over || now < room.turnEndsAt) break;
      const r = Mystery.timeoutTurn(my);
      if (!r) break;
      afterMystery(room, r.actor, r.result, room.turnEndsAt);
      continue;
    }
    if (room.game === "land") {
      const l = room.land;
      if (room.status !== "playing" || !l || l.over || now < room.turnEndsAt) break;
      const r = Land.timeoutTurn(l);
      if (!r) break;
      afterLand(room, r.actor, r.result, room.turnEndsAt);
      continue;
    }
    if (room.game === "jungle") {
      const j = room.jungle;
      if (room.status !== "playing" || !j || j.over || now < room.turnEndsAt) break;
      const r = Jungle.timeoutTurn(j);
      if (!r) break;
      afterJungle(room, r.actor, r.result, room.turnEndsAt);
      continue;
    }
    const s = room.splendor;
    if (room.status !== "playing" || !s || s.over || now < room.turnEndsAt) break;
    const who = turnUserOf(s);
    const result = timeoutTurn(s);
    if (who === null) break;
    afterMove(room, who, result, room.turnEndsAt);
  }
};

const cleanup = (now: number) => {
  for (const room of store.rooms.values()) {
    advance(room, now);
    if (room.members.size === 0 || now - room.updatedAt > ROOM_IDLE_MS) store.rooms.delete(room.id);
  }
};

const getRoom = (roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) throw new BoardgameError("방이 없어요.", 404);
  return room;
};
const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new BoardgameError("방에 참가하지 않았어요.", 404);
  return m;
};
const getJungle = (room: Room) => {
  if (room.status !== "playing" || !room.jungle) throw new BoardgameError("게임 중이 아니에요.", 409);
  return room.jungle;
};
const getMystery = (room: Room) => {
  if (room.status !== "playing" || !room.mystery) throw new BoardgameError("게임 중이 아니에요.", 409);
  return room.mystery;
};
const getLand = (room: Room) => {
  if (room.status !== "playing" || !room.land) throw new BoardgameError("게임 중이 아니에요.", 409);
  return room.land;
};
const getSplendor = (room: Room) => {
  if (room.status !== "playing" || !room.splendor) throw new BoardgameError("게임 중이 아니에요.", 409);
  return room.splendor;
};

const toView = (room: Room, viewerId: number | null, now: number): BoardgameRoomView => {
  const showGame = room.status !== "lobby";
  return {
    id: room.id,
    name: room.name,
    game: room.game,
    hostId: room.hostId,
    status: room.status,
    max: maxOf(room),
    members: [...room.members.values()].map(m => ({
      userId: m.userId, nickname: m.nickname, ready: m.ready, playing: showGame && room.players.includes(m.userId) && !(room.game === "mystery" && room.mystery?.players[m.userId]?.gone) && !(room.game === "land" && room.land?.players[m.userId]?.out),
    })),
    turnEndsAt: room.turnEndsAt,
    turnMs: room.turnMs,
    endReason: room.endReason,
    splendor: showGame && room.game === "splendor" && room.splendor ? toSplendorView(room.splendor, viewerId) : null,
    jungle: showGame && room.game === "jungle" && room.jungle ? Jungle.toJungleView(room.jungle, viewerId) : null,
    mystery: showGame && room.game === "mystery" && room.mystery ? Mystery.toMysteryView(room.mystery, viewerId) : null,
    land: showGame && room.game === "land" && room.land ? Land.toLandView(room.land) : null,
    chat: room.chat,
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

/** 내 행동 하나 처리 (공통: 살아 있음 표시 → 시간 따라잡기 → 행동 → 기록) */
const doMove = (userId: number, roomId: number, fn: (s: SplendorState) => MoveResult | null): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const s = getSplendor(room);
  const result = fn(s);
  afterMove(room, userId, result, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

const doJungle = (userId: number, roomId: number, fn: (j: Jungle.JungleState) => MoveResult | null): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const result = fn(getJungle(room));
  afterJungle(room, userId, result, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

const doMystery = (userId: number, roomId: number, fn: (m: Mystery.MysteryState) => MoveResult): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const result = fn(getMystery(room));
  afterMystery(room, userId, result, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

const doLand = (userId: number, roomId: number, fn: (l: Land.LandState) => MoveResult): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  const result = fn(getLand(room));
  afterLand(room, userId, result, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

// ------------------------------------------------------------ 공개 함수

export const listRooms = (): BoardgameRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  return [...store.rooms.values()].map(r => ({
    id: r.id, name: r.name, host: nick(r, r.hostId), game: r.game, status: r.status, memberCount: r.members.size, max: maxOf(r),
  })).sort((a, b) => b.id - a.id);
};

type User = { userId: number; nickname: string };
const newMember = (u: User, now: number): Member => ({ userId: u.userId, nickname: u.nickname, lastSeen: now, ready: false, lastChatAt: 0 });

export const createRoom = (user: User, name: string, game: unknown): BoardgameRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const gameId: BoardGameId = isBoardGameId(game) ? game : "splendor";
  const info = boardGameInfo(gameId);
  if (info.soon) throw new BoardgameError(`${info.title}은(는) 아직 준비 중이에요. (패치 예정)`, 409);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 ${info.title}`,
    game: gameId,
    hostId: user.userId,
    status: "lobby",
    members: new Map([[user.userId, newMember(user, now)]]),
    players: [], splendor: null, jungle: null, mystery: null, land: null, mysteryTurn: 0, mysteryLeft: 0, turnEndsAt: now, turnMs: TURN_MS, seenTurn: -1, endReason: null,
    chat: [], nextChatId: 1, updatedAt: now,
  };
  store.rooms.set(room.id, room);
  say(room, `${user.nickname} 님이 ${info.icon} ${info.title} 방을 만들었어요. (${info.min}~${info.max}명)`);
  return toView(room, user.userId, now);
};

export const joinRoom = (user: User, roomId: number): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) { existing.lastSeen = now; return toView(room, user.userId, now); }
  if (room.members.size >= maxOf(room)) throw new BoardgameError(`방이 꽉 찼어요. (최대 ${maxOf(room)}명)`, 409);
  room.members.set(user.userId, newMember(user, now));
  say(room, room.status === "playing" ? `${user.nickname} 님이 들어왔어요. 구경하다가 다음 판부터 참여해요.` : `${user.nickname} 님이 들어왔어요.`);
  room.updatedAt = now;
  return toView(room, user.userId, now);
};

export const leaveRoom = (userId: number, roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) return;
  removeMember(room, userId, Date.now());
  if (room.members.size === 0) store.rooms.delete(room.id);
};

export const syncRoom = (userId: number, roomId: number): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  return toView(room, userId, now);
};

export const setReady = (userId: number, roomId: number, ready: boolean): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  if (room.status === "playing") throw new BoardgameError("게임 중이에요.", 409);
  if (m.ready !== ready && ready) say(room, `${m.nickname} 님 준비 완료!`);
  m.ready = ready;
  room.updatedAt = now;
  return toView(room, userId, now);
};

/** 방장: 게임 시작 (방장 말고 모두 준비 완료여야 한다) */
export const startGame = (userId: number, roomId: number): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  if (room.hostId !== userId) throw new BoardgameError("방장만 시작할 수 있어요.", 403);
  if (room.status === "playing") throw new BoardgameError("이미 진행 중이에요.", 409);
  if (room.members.size < minOf(room)) throw new BoardgameError(`${minOf(room)}명 이상 모여야 시작할 수 있어요.`);
  const waiting = [...room.members.values()].filter(m => m.userId !== room.hostId && !m.ready);
  if (waiting.length) throw new BoardgameError(`${waiting.map(m => m.nickname).join(", ")} 님이 아직 준비 완료를 누르지 않았어요.`, 409);
  for (const m of room.members.values()) m.ready = false;
  room.players = [...room.members.keys()].slice(0, maxOf(room));
  room.status = "playing";
  room.endReason = null;
  room.mystery = null;
  room.land = null;
  if (room.game === "land") {
    const names = new Map(room.players.map(id => [id, nick(room, id)]));
    const l = Land.createLand(room.players, id => names.get(id) ?? "나간 사람");
    room.splendor = null;
    room.jungle = null;
    room.land = l;
    room.seenTurn = l.turnCount;
    room.turnMs = Land.phaseMs(l);
    room.turnEndsAt = now + room.turnMs;
    say(room, `게임 시작! ${START_CASH}만을 들고 떠나요 (뒤 순서는 조금 더 받아요). 순서: ${l.order.map(id => nick(room, id)).join(" → ")}. ${LAND_ROUNDS}라운드가 끝났을 때 재산이 가장 많으면 이겨요.`);
  } else if (room.game === "mystery") {
    const names = new Map(room.players.map(id => [id, nick(room, id)]));
    const my = Mystery.createMystery(room.players, id => names.get(id) ?? "나간 사람");
    room.splendor = null;
    room.jungle = null;
    room.mystery = my;
    room.seenTurn = my.turnCount;
    room.mysteryTurn = my.turnNo;
    room.mysteryLeft = 0;
    room.turnMs = MYSTERY_TURN_MS;
    room.turnEndsAt = now + MYSTERY_TURN_MS;
    say(room, `게임 시작! 카드를 ${my.players[my.turn].hand.length}장씩 나눴어요.${my.publicCards.length ? ` 남은 카드는 모두에게 공개: ${my.publicCards.map(cardName).join(" · ")}` : ""}`);
    say(room, `첫 차례는 ${nick(room, my.turn)} 님!${room.players.length === 2 ? " 둘이 할 때는 야시장 관리인도 카드를 갖고 반박해요." : ""}`);
  } else if (room.game === "jungle") {
    const names = new Map(room.players.map(id => [id, nick(room, id)]));
    room.splendor = null;
    room.jungle = Jungle.createJungle(room.players, id => names.get(id) ?? "나간 사람");
    room.seenTurn = room.jungle.turnCount;
    room.turnMs = JUNGLE_GIVE_MS;
    room.turnEndsAt = now + JUNGLE_GIVE_MS;
    say(room, `게임 시작! 카드를 ${room.jungle.order.map(id => `${nick(room, id)} ${room.jungle!.players[id].hand.length}장`).join(" · ")}씩 나눴어요. 같은 몬스터 ${JUNGLE_LOSE_COUNT}장이 앞에 쌓이면 져요. 첫 차례는 ${nick(room, room.jungle.giver)} 님!`);
  } else {
    room.jungle = null;
    room.splendor = createSplendor(room.players);
    room.seenTurn = room.splendor.turnCount;
    room.turnMs = TURN_MS;
    room.turnEndsAt = now + TURN_MS;
    say(room, `게임 시작! 순서: ${room.splendor.order.map(id => nick(room, id)).join(" → ")}. 15점을 먼저 넘기면 그 바퀴까지 하고 끝나요.`);
  }
  room.updatedAt = now;
  return toView(room, userId, now);
};

// ---- 스플렌더 행동

const asGems = (v: unknown): Gem[] => (Array.isArray(v) ? v.filter((x): x is Gem => (GEMS as readonly string[]).includes(x)) : []);

export const splendorTake = (userId: number, roomId: number, gems: unknown) =>
  doMove(userId, roomId, s => takeTokens(s, userId, asGems(gems)));

export const splendorReserve = (userId: number, roomId: number, cardId: unknown, tier: unknown) =>
  doMove(userId, roomId, s => reserveCard(s, userId, {
    cardId: cardId === undefined || cardId === null ? undefined : Number(cardId),
    tier: [1, 2, 3].includes(Number(tier)) ? (Number(tier) as Tier) : undefined,
  }));

export const splendorBuy = (userId: number, roomId: number, cardId: unknown) =>
  doMove(userId, roomId, s => buyCard(s, userId, Number(cardId)));

export const splendorDiscard = (userId: number, roomId: number, color: unknown) =>
  doMove(userId, roomId, s => {
    if (!(TOKEN_COLORS as readonly string[]).includes(String(color))) throw new BoardgameError("돌려줄 토큰 색을 골라 주세요.");
    return discardToken(s, userId, color as TokenColor);
  });

export const splendorPass = (userId: number, roomId: number) => doMove(userId, roomId, s => passTurn(s, userId));

// ---- 정글 포커 행동

export const jungleGive = (userId: number, roomId: number, card: unknown, to: unknown, claim: unknown) =>
  doJungle(userId, roomId, j => Jungle.giveCard(j, userId, Number(card), to, Number(claim)));

export const jungleGuess = (userId: number, roomId: number, saidTrue: unknown) =>
  doJungle(userId, roomId, j => Jungle.guessCard(j, userId, saidTrue === true));

export const junglePeek = (userId: number, roomId: number) => doJungle(userId, roomId, j => Jungle.peekCard(j, userId));

export const junglePass = (userId: number, roomId: number, to: unknown, claim: unknown) =>
  doJungle(userId, roomId, j => Jungle.passCard(j, userId, to, Number(claim)));

// ---- 도둑 잡기 행동 (값 검사는 lib/mysteryEngine.ts 에서 한다)

export const mysteryMove = (userId: number, roomId: number, place: unknown) => doMystery(userId, roomId, m => Mystery.moveTo(m, userId, place));
export const mysteryGuess = (userId: number, roomId: number, person: unknown, tool: unknown) => doMystery(userId, roomId, m => Mystery.guess(m, userId, person, tool));
export const mysteryShow = (userId: number, roomId: number, card: unknown) => doMystery(userId, roomId, m => Mystery.showCard(m, userId, card));
export const mysteryAccuse = (userId: number, roomId: number, person: unknown, tool: unknown, place: unknown) =>
  doMystery(userId, roomId, m => Mystery.accuse(m, userId, person, tool, place));
export const mysteryEnd = (userId: number, roomId: number) => doMystery(userId, roomId, m => Mystery.endTurn(m, userId));

// ---- 지구 한 바퀴 행동 (값 검사는 lib/landEngine.ts 에서 한다)

export const landRoll = (userId: number, roomId: number, dice: unknown) => doLand(userId, roomId, l => Land.rollDice(l, userId, dice));
export const landRescue = (userId: number, roomId: number) => doLand(userId, roomId, l => Land.callRescue(l, userId));
export const landAnswer = (userId: number, roomId: number, yes: unknown) => doLand(userId, roomId, l => Land.answer(l, userId, yes));
export const landPick = (userId: number, roomId: number, cell: unknown) => doLand(userId, roomId, l => Land.pickCell(l, userId, cell));
export const landSell = (userId: number, roomId: number, cell: unknown) => doLand(userId, roomId, l => Land.sellLand(l, userId, cell));

export const chat = (userId: number, roomId: number, text: unknown): BoardgameRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, CHAT_MAX_LEN);
  if (!clean) throw new BoardgameError("내용을 적어 주세요.");
  if (now - m.lastChatAt < CHAT_GAP_MS) throw new BoardgameError("조금 천천히 보내 주세요.", 429);
  m.lastChatAt = now;
  say(room, clean, "chat", m);
  room.updatedAt = now;
  return toView(room, userId, now);
};
