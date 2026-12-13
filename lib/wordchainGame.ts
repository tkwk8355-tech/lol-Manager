// =============================================================
// 미니게임: 끝말잇기 (서버 메모리 상태) — 라이어 게임 · 오목과 같은 구조
// - 방/게임 상태는 서버 프로세스 메모리에 둔다. 서버를 재시작하면 방은 사라진다.
// - 요청이 들어올 때마다 advance()로 시간 초과 · 나간 사람 · 쉬는 시간을 따라잡는다.
// - 2~6명. 방을 만들 때 '몇 번 이기면 우승'(winTarget)을 정한다.
// - 방장을 뺀 모두가 '준비 완료'를 눌러야 방장이 시작할 수 있다. 우승자가 나오면 다음 게임도 다시 준비한다.
// - 한 라운드: 서버가 제시어를 주고, 정해진 순서대로 앞 단어 끝 글자(두음법칙 가능)로 시작하는 단어를 말한다.
//   시간 안에 못 말하면 탈락. 마지막까지 남은 한 사람이 라운드 승리(+1승). winTarget 승을 먼저 채우면 우승.
// - 단어: 사전(lib/wordchainWords.ts)에 있는 명사, 2~5글자, 이번 라운드에 안 나온 것, 한방 단어(뒤에 이을 말이 없는 단어) 금지.
// - 클랜 포인트와는 상관없다.
// =============================================================

import {
  CHAT_MAX_LEN, DEFAULT_WIN_TARGET, ROUND_BREAK_MS, WIN_OPTIONS, WORDCHAIN_MAX_PLAYERS, WORDCHAIN_MIN_PLAYERS,
  WORD_MAX_LEN, WORD_MIN_LEN, WordchainGameError, cleanWord, isHangulWord, startCharsFor, turnMsFor,
  type ChainWord, type WordchainChat, type WordchainEndReason, type WordchainRoomSummary, type WordchainRoomView, type WordchainStatus,
} from "./wordchainShared";
import { WORDCHAIN_SEEDS_TEXT, WORDCHAIN_WORDS_TEXT } from "./wordchainWords";

export * from "./wordchainShared";

const STALE_MS = 15_000; // 이만큼 응답이 없으면 나간 것으로 본다
const ROOM_IDLE_MS = 30 * 60_000;
const MAX_CHAT = 150;
const CHAT_GAP_MS = 400;
const VIEW_CHAIN = 40; // 화면에 보내는 최근 단어 수

// ------------------------------------------------------------ 사전 (처음 쓸 때 한 번만 만든다)

type Dict = { words: Set<string>; startCount: Map<string, number>; seeds: string[] };
const g = globalThis as unknown as { __wordchainDict?: Dict; __wordchainStore?: Store };

const loadDict = (): Dict => {
  if (g.__wordchainDict) return g.__wordchainDict;
  const list = WORDCHAIN_WORDS_TEXT.split(" ");
  const words = new Set(list);
  const startCount = new Map<string, number>();
  for (const w of list) startCount.set(w[0], (startCount.get(w[0]) ?? 0) + 1);
  const seeds = WORDCHAIN_SEEDS_TEXT.split(" ").filter(w => words.has(w)); // 자주 쓰는 쉬운 명사
  g.__wordchainDict = { words, startCount, seeds };
  return g.__wordchainDict;
};

/** 끝 글자(두음법칙 포함)로 시작하는 단어가 사전에 하나도 없으면 한방 단어 */
const isOneShot = (dict: Dict, w: string) => startCharsFor(w).every(ch => !dict.startCount.get(ch));

// ------------------------------------------------------------ 방

type Member = { userId: number; nickname: string; lastSeen: number; wins: number; ready: boolean; lastChatAt: number };

type Room = {
  id: number;
  name: string;
  hostId: number;
  winTarget: number;
  status: WordchainStatus;
  members: Map<number, Member>;
  order: number[]; // 이번 게임 참가자 차례 순서 (게임 중에 나가면 빠진다)
  alive: Set<number>; // 이번 라운드에서 안 떨어진 사람
  round: number;
  turnUserId: number | null;
  turnEndsAt: number;
  turnMs: number;
  chain: ChainWord[];
  used: Set<string>;
  roundWinnerId: number | null;
  breakEndsAt: number;
  champions: number[];
  endReason: WordchainEndReason | null;
  chat: WordchainChat[];
  nextChatId: number;
  updatedAt: number;
};

type Store = { rooms: Map<number, Room>; nextId: number };
const store: Store = g.__wordchainStore ?? (g.__wordchainStore = { rooms: new Map(), nextId: 1 });

const nick = (room: Room, userId: number | null) => (userId === null ? "" : room.members.get(userId)?.nickname ?? "나간 사람");
const inMatch = (room: Room) => room.status === "playing" || room.status === "break";
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const lastWord = (room: Room) => room.chain[room.chain.length - 1]?.word ?? "";
const charsText = (chars: string[]) => chars.map(c => `'${c}'`).join(" 또는 ");

const say = (room: Room, text: string, kind: WordchainChat["kind"] = "system", from?: Member) => {
  room.chat.push({ id: room.nextChatId++, userId: from?.userId ?? null, nickname: from?.nickname ?? "", text, at: Date.now(), kind });
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
};

// ------------------------------------------------------------ 진행

/** 차례 순서에서 fromId 다음으로 살아 있는 사람 */
const nextAlive = (room: Room, fromId: number): number | null => {
  const idx = room.order.indexOf(fromId);
  const n = room.order.length;
  for (let k = 1; k <= n; k++) {
    const id = room.order[(idx + k + n) % n];
    if (id !== fromId && room.alive.has(id)) return id;
  }
  return null;
};

const setTurn = (room: Room, userId: number, now: number) => {
  room.turnUserId = userId;
  room.turnMs = turnMsFor(room.chain.length - 1);
  room.turnEndsAt = now + room.turnMs;
};

const endMatch = (room: Room, reason: WordchainEndReason, champions: number[], now: number) => {
  room.status = "done";
  room.endReason = reason;
  room.champions = champions;
  room.turnUserId = null;
  room.turnEndsAt = now;
  room.alive.clear();
  for (const m of room.members.values()) m.ready = false; // 다음 게임도 다시 준비
  if (reason === "tooFew") say(room, "사람이 너무 적어져서 게임이 끝났어요.");
};

const startRound = (room: Room, now: number) => {
  room.order = room.order.filter(id => room.members.has(id));
  if (room.order.length < WORDCHAIN_MIN_PLAYERS) { endMatch(room, "tooFew", [], now); return; }
  const dict = loadDict();
  room.round++;
  room.alive = new Set(room.order);
  const seed = pick(dict.seeds);
  room.chain = [{ userId: null, word: seed }];
  room.used = new Set([seed]);
  room.roundWinnerId = null;
  room.status = "playing";
  const starter = room.order[(room.round - 1) % room.order.length]; // 라운드마다 첫 차례를 돌린다
  setTurn(room, starter, now);
  say(room, `라운드 ${room.round} 시작! 제시어는 '${seed}' → ${charsText(startCharsFor(seed))}(으)로 시작하는 단어. 첫 차례 ${nick(room, starter)} 님`);
};

const winRound = (room: Room, winnerId: number | null, now: number) => {
  room.turnUserId = null;
  room.turnEndsAt = now;
  const w = winnerId === null ? undefined : room.members.get(winnerId);
  if (!w) { endMatch(room, "tooFew", [], now); return; }
  w.wins++;
  say(room, `🎉 ${w.nickname} 님 라운드 ${room.round} 승리! (${w.wins}/${room.winTarget}승)`);
  if (w.wins >= room.winTarget) {
    endMatch(room, "champion", [w.userId], now);
    say(room, `🏆 ${w.nickname} 님이 ${room.winTarget}승을 먼저 채워서 최종 우승! 다음 게임은 모두 0승부터 시작해요.`);
    return;
  }
  room.status = "break";
  room.roundWinnerId = w.userId;
  room.breakEndsAt = now + ROUND_BREAK_MS;
};

/** 라운드에서 떨어뜨리기 (시간 초과 · 나감). leaving 이면 게임 참가자 순서에서도 뺀다 */
const eliminate = (room: Room, userId: number, why: "timeout" | "left", now: number) => {
  const next = nextAlive(room, userId);
  const wasTurn = room.turnUserId === userId;
  room.alive.delete(userId);
  if (why === "left") room.order = room.order.filter(id => id !== userId);
  if (why === "timeout") say(room, `💥 ${nick(room, userId)} 님 시간 초과로 탈락!`);
  if (room.order.length < WORDCHAIN_MIN_PLAYERS && why === "left") { endMatch(room, "tooFew", [], now); return; }
  if (room.alive.size <= 1) { winRound(room, [...room.alive][0] ?? null, now); return; }
  if (wasTurn && next !== null) setTurn(room, next, now); // 다음 사람이 같은 단어에 이어서
};

const removeMember = (room: Room, userId: number, now: number) => {
  const m = room.members.get(userId);
  if (!m) return;
  if (inMatch(room) && room.order.includes(userId)) {
    if (room.status === "playing" && room.alive.has(userId)) {
      room.members.delete(userId);
      say(room, `${m.nickname} 님이 나갔어요. (탈락)`);
      eliminate(room, userId, "left", now);
    } else {
      room.members.delete(userId);
      say(room, `${m.nickname} 님이 나갔어요.`);
      room.order = room.order.filter(id => id !== userId);
      room.alive.delete(userId);
      if (room.order.length < WORDCHAIN_MIN_PLAYERS) endMatch(room, "tooFew", [], now);
    }
  } else {
    room.members.delete(userId);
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
  for (let guard = 0; guard < 20; guard++) {
    if (room.status === "playing" && room.turnUserId !== null && now >= room.turnEndsAt) eliminate(room, room.turnUserId, "timeout", room.turnEndsAt);
    else if (room.status === "break" && now >= room.breakEndsAt) startRound(room, room.breakEndsAt);
    else break;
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
  if (!room) throw new WordchainGameError("방이 없어요.", 404);
  return room;
};
const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new WordchainGameError("방에 참가하지 않았어요.", 404);
  return m;
};

const toView = (room: Room, now: number): WordchainRoomView => {
  const playingNow = inMatch(room) || room.status === "done";
  const lw = lastWord(room);
  return {
    id: room.id,
    name: room.name,
    hostId: room.hostId,
    status: room.status,
    winTarget: room.winTarget,
    members: [...room.members.values()].map(m => ({
      userId: m.userId, nickname: m.nickname, wins: m.wins, ready: m.ready,
      playing: playingNow && room.order.includes(m.userId),
      alive: room.alive.has(m.userId),
    })),
    order: room.order,
    round: room.round,
    turnUserId: room.status === "playing" ? room.turnUserId : null,
    turnEndsAt: room.turnEndsAt,
    turnMs: room.turnMs,
    chain: room.chain.slice(-VIEW_CHAIN),
    wordCount: Math.max(0, room.chain.length - 1),
    nextChars: lw ? startCharsFor(lw) : [],
    roundWinnerId: room.status === "break" ? room.roundWinnerId : null,
    breakEndsAt: room.breakEndsAt,
    champions: room.champions,
    endReason: room.endReason,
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

// ------------------------------------------------------------ 공개 함수

export const listRooms = (): WordchainRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  return [...store.rooms.values()].map(r => ({
    id: r.id, name: r.name, host: nick(r, r.hostId), status: r.status, memberCount: r.members.size, winTarget: r.winTarget,
  })).sort((a, b) => b.id - a.id);
};

type User = { userId: number; nickname: string };
const newMember = (u: User, now: number): Member => ({ userId: u.userId, nickname: u.nickname, lastSeen: now, wins: 0, ready: false, lastChatAt: 0 });

export const createRoom = (user: User, name: string, winTarget: unknown): WordchainRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const target = Number(winTarget);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 끝말잇기`,
    hostId: user.userId,
    winTarget: (WIN_OPTIONS as readonly number[]).includes(target) ? target : DEFAULT_WIN_TARGET,
    status: "lobby",
    members: new Map([[user.userId, newMember(user, now)]]),
    order: [], alive: new Set(), round: 0, turnUserId: null, turnEndsAt: now, turnMs: turnMsFor(0),
    chain: [], used: new Set(), roundWinnerId: null, breakEndsAt: now, champions: [], endReason: null,
    chat: [], nextChatId: 1, updatedAt: now,
  };
  store.rooms.set(room.id, room);
  say(room, `${user.nickname} 님이 방을 만들었어요. ${room.winTarget}승을 먼저 하면 우승!`);
  return toView(room, now);
};

export const joinRoom = (user: User, roomId: number): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) { existing.lastSeen = now; return toView(room, now); }
  if (room.members.size >= WORDCHAIN_MAX_PLAYERS) throw new WordchainGameError(`방이 꽉 찼어요. (최대 ${WORDCHAIN_MAX_PLAYERS}명)`, 409);
  room.members.set(user.userId, newMember(user, now));
  say(room, inMatch(room) ? `${user.nickname} 님이 들어왔어요. 다음 게임부터 참여해요.` : `${user.nickname} 님이 들어왔어요.`);
  room.updatedAt = now;
  return toView(room, now);
};

export const leaveRoom = (userId: number, roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) return;
  removeMember(room, userId, Date.now());
  if (room.members.size === 0) store.rooms.delete(room.id);
};

export const syncRoom = (userId: number, roomId: number): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  return toView(room, now);
};

/** 준비 완료 / 준비 취소 (대기실 · 게임이 끝난 뒤) */
export const setReady = (userId: number, roomId: number, ready: boolean): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  if (inMatch(room)) throw new WordchainGameError("게임 중이에요.", 409);
  if (m.ready !== ready && ready) say(room, `${m.nickname} 님 준비 완료!`);
  m.ready = ready;
  room.updatedAt = now;
  return toView(room, now);
};

/** 방장: 게임 시작 (방장 말고 모두 준비 완료여야 한다). 모두 0승부터 */
export const startGame = (userId: number, roomId: number): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  if (room.hostId !== userId) throw new WordchainGameError("방장만 시작할 수 있어요.", 403);
  if (inMatch(room)) throw new WordchainGameError("이미 진행 중이에요.", 409);
  if (room.members.size < WORDCHAIN_MIN_PLAYERS) throw new WordchainGameError(`${WORDCHAIN_MIN_PLAYERS}명 이상 모여야 시작할 수 있어요.`);
  const waiting = [...room.members.values()].filter(m => m.userId !== room.hostId && !m.ready);
  if (waiting.length) throw new WordchainGameError(`${waiting.map(m => m.nickname).join(", ")} 님이 아직 준비 완료를 누르지 않았어요.`, 409);
  for (const m of room.members.values()) { m.wins = 0; m.ready = false; }
  room.order = shuffle([...room.members.keys()]);
  room.round = 0;
  room.champions = [];
  room.endReason = null;
  say(room, `게임 시작! ${room.winTarget}승을 먼저 하면 우승. 순서: ${room.order.map(id => nick(room, id)).join(" → ")}`);
  startRound(room, now);
  room.updatedAt = now;
  return toView(room, now);
};

/** 내 차례에 단어 내기. 틀리면 오류만 돌려주고 시간 안에 다시 낼 수 있다 */
export const submitWord = (userId: number, roomId: number, raw: unknown): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  if (room.status !== "playing") throw new WordchainGameError("지금은 단어를 낼 수 없어요.", 409);
  if (room.turnUserId !== userId) throw new WordchainGameError("내 차례가 아니에요.", 409);
  const word = cleanWord(raw);
  if (!word) throw new WordchainGameError("단어를 적어 주세요.");
  if (!isHangulWord(word)) throw new WordchainGameError("한글 단어만 쓸 수 있어요.");
  if (word.length < WORD_MIN_LEN || word.length > WORD_MAX_LEN) throw new WordchainGameError(`${WORD_MIN_LEN}~${WORD_MAX_LEN}글자 단어만 쓸 수 있어요.`);
  const chars = startCharsFor(lastWord(room));
  if (!chars.includes(word[0])) throw new WordchainGameError(`${charsText(chars)}(으)로 시작해야 해요.`);
  if (room.used.has(word)) throw new WordchainGameError("이번 라운드에 이미 나온 단어예요.");
  const dict = loadDict();
  if (!dict.words.has(word)) throw new WordchainGameError(`'${word}'은(는) 사전에 없어요. (명사만 돼요)`);
  if (isOneShot(dict, word)) throw new WordchainGameError(`'${word}'은(는) 뒤에 이을 단어가 없는 한방 단어라서 쓸 수 없어요.`);
  room.chain.push({ userId, word });
  room.used.add(word);
  say(room, word, "word", m);
  const next = nextAlive(room, userId);
  if (next === null) winRound(room, userId, now); // 혼자 남은 경우 (보통은 없음)
  else setTurn(room, next, now);
  room.updatedAt = now;
  return toView(room, now);
};

export const chat = (userId: number, roomId: number, text: unknown): WordchainRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, CHAT_MAX_LEN);
  if (!clean) throw new WordchainGameError("내용을 적어 주세요.");
  if (now - m.lastChatAt < CHAT_GAP_MS) throw new WordchainGameError("조금 천천히 보내 주세요.", 429);
  m.lastChatAt = now;
  say(room, clean, "chat", m);
  room.updatedAt = now;
  return toView(room, now);
};

/** 확인용: 사전에 있는 단어인지 */
export const hasWord = (w: string) => loadDict().words.has(w);
