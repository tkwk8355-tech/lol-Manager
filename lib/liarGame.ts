// =============================================================
// 미니게임: 라이어 게임 (서버 메모리 상태) — 오목 · 장기와 같은 구조
// - 방/게임 상태는 서버 프로세스 메모리에 둔다. 서버를 재시작하면 방은 사라진다.
// - 요청이 들어올 때마다 advance()로 시간 초과 · 나간 사람을 따라잡는다.
// - 진행: 대기실 → 힌트(한 사람씩 30초 동안 한마디, 1~2바퀴) → 투표(30초, 채팅으로 토론하며)
//         → 라이어가 지목되면 제시어 맞히기(15초) → 결과. 방장이 '다음 판'을 누른다. 채팅은 언제나 열려 있다.
// - 라이어 1명만 제시어를 모르고 주제만 안다. 바보 모드면 라이어는 같은 주제의 다른 단어를 받고 자기가 라이어인 줄 모른다.
// - 점수 (방이 없어질 때까지 쌓인다, 클랜 포인트와는 상관없음):
//   라이어를 지목했고 라이어가 제시어를 못 맞힘 → 참여자(라이어 빼고) 모두 +1
//   라이어를 지목했지만 라이어가 제시어를 맞힘 → 모두 0점
//   라이어가 살아남음(엉뚱한 사람 지목 · 표가 갈림) → 라이어만 +2
//   힌트 차례에 시간 초과 → 그 사람만 -1 (0점 아래로는 안 내려감)
//   LIAR_WIN_SCORE(10점)를 먼저 낸 사람이 최종 우승 (같은 판에 여럿이 넘기면 점수가 가장 높은 사람들이 공동 우승).
//   우승자가 나온 뒤 다음 판을 시작하면 모두 0점부터 다시 시작한다.
// - 게임 중에 들어온 사람은 구경만 하고(제시어는 안 보임) 다음 판부터 참여한다.
// - 준비 완료: 방장을 뺀 모두가 '준비 완료'를 눌러야 방장이 시작할 수 있다. 판이 시작되면 준비가 풀려서 다음 판도 다시 준비한다.
// =============================================================

import {
  CHAT_MAX_LEN, DESC_MAX_LEN, DESC_MS, GUESS_MS, LIAR_MAX_PLAYERS, LIAR_MIN_PLAYERS,
  LIAR_WIN_SCORE, LiarGameError, VOTE_MS, isCategoryChoice, sameWord, type LiarTopicMap,
  type LiarChat, type LiarDesc, type LiarEndReason, type LiarRoomSummary, type LiarRoomView, type LiarSettings, type LiarStatus,
} from "./liarShared";

export * from "./liarShared";

const STALE_MS = 15_000; // 이만큼 응답이 없으면 나간 것으로 본다
const ROOM_IDLE_MS = 30 * 60_000;
const MAX_CHAT = 120;
const CHAT_GAP_MS = 400; // 도배 방지

type Member = { userId: number; nickname: string; lastSeen: number; score: number; lastChatAt: number; ready: boolean; autoReady?: boolean };

type Room = {
  id: number;
  name: string;
  hostId: number;
  status: LiarStatus;
  settings: LiarSettings;
  members: Map<number, Member>;
  players: number[];
  liarId: number | null;
  category: string | null;
  word: string | null;
  liarWord: string | null;
  turnIndex: number;
  round: number;
  phaseEndsAt: number;
  descs: LiarDesc[];
  votes: Map<number, number>;
  accusedId: number | null;
  guess: string | null;
  result: LiarRoomView["result"];
  champions: number[];
  chat: LiarChat[];
  nextChatId: number;
  updatedAt: number;
};

type Store = { rooms: Map<number, Room>; nextId: number };
const g = globalThis as unknown as { __liarStore?: Store };
const store: Store = g.__liarStore ?? (g.__liarStore = { rooms: new Map(), nextId: 1 });

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const nick = (room: Room, userId: number) => room.members.get(userId)?.nickname ?? "누군가";
const inGame = (room: Room) => room.status !== "lobby" && room.status !== "done";

const say = (room: Room, text: string, kind: LiarChat["kind"] = "system", from?: Member) => {
  room.chat.push({ id: room.nextChatId++, userId: from?.userId ?? null, nickname: from?.nickname ?? "", text, at: Date.now(), kind });
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
};

// ------------------------------------------------------------ 진행

const endGame = (room: Room, liarWon: boolean, reason: LiarEndReason, now: number) => {
  room.status = "done";
  room.phaseEndsAt = now;
  const liarId = room.liarId!;
  if (reason === "wrong" || reason === "tie") { const m = room.members.get(liarId); if (m) m.score += 2; } // 라이어 생존
  else if (reason === "caught") {
    for (const id of room.players) { if (id !== liarId) { const m = room.members.get(id); if (m) m.score += 1; } }
  } // guessed(라이어가 맞힘) · 나감 · 인원 부족은 모두 0점
  room.result = {
    liarId, liarWon, reason, word: room.word!, liarWord: room.liarWord, guess: room.guess,
    votes: [...room.votes.entries()].map(([voter, target]) => ({ voter, target })),
  };
  say(room, reason === "guessed" ? `라이어(${nick(room, liarId)})가 제시어를 맞혔어요! 이번 판은 모두 0점`
    : liarWon ? `라이어(${nick(room, liarId)}) 생존! 라이어 +2점` : `라이어(${nick(room, liarId)}) 검거! 참여자 모두 +1점`);

  // 10점을 넘긴 사람이 있으면 최종 우승
  const reached = [...room.members.values()].filter(m => m.score >= LIAR_WIN_SCORE);
  if (reached.length) {
    const best = Math.max(...reached.map(m => m.score));
    const champs = reached.filter(m => m.score === best);
    room.champions = champs.map(m => m.userId);
    say(room, `🏆 ${champs.map(m => m.nickname).join(", ")} 님 ${best}점으로 ${champs.length > 1 ? "공동 " : ""}최종 우승! 다음 판은 모두 0점부터 시작해요.`);
  }
};

const startVote = (room: Room, now: number) => {
  room.status = "vote";
  room.phaseEndsAt = now + VOTE_MS;
  room.votes.clear();
  say(room, `힌트 끝! ${VOTE_MS / 1000}초 안에 라이어라고 생각하는 사람에게 투표하세요. (채팅으로 이야기해도 돼요)`);
};


/** 다음 설명 차례로 (다 돌았으면 토론) */
const nextTurn = (room: Room, now: number) => {
  room.turnIndex++;
  if (room.turnIndex >= room.players.length) {
    if (room.round < room.settings.rounds) {
      room.round++;
      room.turnIndex = 0;
      say(room, `${room.round}바퀴째 설명을 시작해요.`);
    } else { startVote(room, now); return; }
  }
  room.phaseEndsAt = now + DESC_MS;
};

const tally = (room: Room, now: number) => {
  const count = new Map<number, number>();
  for (const t of room.votes.values()) count.set(t, (count.get(t) ?? 0) + 1);
  const max = Math.max(0, ...count.values());
  const top = [...count.entries()].filter(([, c]) => c === max).map(([id]) => id);
  if (max === 0 || top.length > 1) { endGame(room, true, "tie", now); return; }
  room.accusedId = top[0];
  say(room, `${nick(room, top[0])} 님이 ${max}표로 지목됐어요.`);
  if (top[0] !== room.liarId) { endGame(room, true, "wrong", now); return; }
  room.status = "guess";
  room.phaseEndsAt = now + GUESS_MS;
  say(room, `라이어가 맞아요! 라이어는 ${GUESS_MS / 1000}초 안에 제시어를 맞히면 역전해요.`);
};

/** 게임 중 사람이 빠졌을 때 */
const dropPlayer = (room: Room, userId: number, now: number) => {
  const idx = room.players.indexOf(userId);
  if (idx < 0 || !inGame(room)) return;
  if (userId === room.liarId) { endGame(room, false, "liarLeft", now); return; }
  room.players.splice(idx, 1);
  room.votes.delete(userId);
  for (const [v, t] of [...room.votes]) if (t === userId) room.votes.delete(v);
  if (room.players.length < LIAR_MIN_PLAYERS) { endGame(room, false, "tooFew", now); return; }
  if (room.status === "describe") {
    if (idx < room.turnIndex) room.turnIndex--;
    else if (idx === room.turnIndex) { room.turnIndex--; nextTurn(room, now); }
  }
  if (room.status === "vote" && room.players.every(p => room.votes.has(p))) tally(room, now);
  if (room.status === "guess" && room.accusedId === userId) endGame(room, true, "wrong", now);
};

const removeMember = (room: Room, userId: number, now: number) => {
  const m = room.members.get(userId);
  if (!m) return;
  room.members.delete(userId);
  say(room, `${m.nickname} 님이 나갔어요.`);
  dropPlayer(room, userId, now);
  if (room.hostId === userId) {
    const next = room.members.values().next().value as Member | undefined;
    if (next) { room.hostId = next.userId; say(room, `이제 ${next.nickname} 님이 방장이에요.`); }
  }
};

const advance = (room: Room, now: number) => {
  for (const m of [...room.members.values()]) {
    if (now - m.lastSeen > STALE_MS) removeMember(room, m.userId, now);
  }
  // 시간 초과는 여러 번 밀려 있을 수 있어서 반복한다
  for (let guard = 0; guard < 40 && inGame(room) && now >= room.phaseEndsAt; guard++) {
    const at = room.phaseEndsAt;
    if (room.status === "describe") {
      const uid = room.players[room.turnIndex];
      room.descs.push({ userId: uid, text: "(시간 초과)", round: room.round, timeout: true });
      say(room, `${nick(room, uid)}: (시간 초과)`, "desc");
      // 힌트를 못 낸 사람은 방 점수 -1 (0점 아래로는 안 내려감)
      const late = room.members.get(uid);
      if (late && late.score > 0) { late.score -= 1; say(room, `${late.nickname} 님 힌트 시간 초과로 -1점`); }
      nextTurn(room, at);
    } else if (room.status === "vote") tally(room, at);
    else if (room.status === "guess") endGame(room, false, "caught", at);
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
  if (!room) throw new LiarGameError("방이 없어요.", 404);
  return room;
};

const getMember = (room: Room, userId: number) => {
  const m = room.members.get(userId);
  if (!m) throw new LiarGameError("방에 참가하지 않았어요.", 404);
  return m;
};

const toView = (room: Room, viewer: number, now: number): LiarRoomView => {
  const playing = room.players.includes(viewer);
  const isLiar = room.liarId === viewer;
  const showWord = inGame(room) || room.status === "done";
  let myWord: string | null = null;
  if (showWord && playing) myWord = isLiar ? (room.settings.fool ? room.liarWord : null) : room.word;
  return {
    id: room.id,
    name: room.name,
    hostId: room.hostId,
    status: room.status,
    settings: room.settings,
    members: [...room.members.values()].map(m => ({ userId: m.userId, nickname: m.nickname, score: m.score, ready: m.ready === true, autoReady: m.autoReady === true })),
    players: room.players,
    turnUserId: room.status === "describe" ? room.players[room.turnIndex] ?? null : null,
    round: room.round,
    phaseEndsAt: room.phaseEndsAt,
    category: showWord ? room.category : null,
    myWord,
    iAmLiar: showWord && playing && isLiar && !room.settings.fool,
    descs: room.descs,
    votedIds: [...room.votes.keys()],
    myVote: room.votes.get(viewer) ?? null,
    accusedId: room.accusedId,
    chat: room.chat,
    champions: room.champions ?? [],
    result: room.status === "done" ? room.result : null,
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

export const listRooms = (): LiarRoomSummary[] => {
  const now = Date.now();
  cleanup(now);
  return [...store.rooms.values()].map(r => ({
    id: r.id, name: r.name, host: nick(r, r.hostId), status: r.status, memberCount: r.members.size,
  }));
};

type User = { userId: number; nickname: string };
const newMember = (u: User, now: number): Member => ({ userId: u.userId, nickname: u.nickname, lastSeen: now, score: 0, lastChatAt: 0, ready: false });

export const createRoom = (user: User, name: string): LiarRoomView => {
  const now = Date.now();
  cleanup(now);
  leaveOtherRooms(user.userId, null, now);
  const room: Room = {
    id: store.nextId++,
    name: name.trim().slice(0, 30) || `${user.nickname}의 방`,
    hostId: user.userId,
    status: "lobby",
    settings: { category: "random", rounds: 1, fool: false },
    members: new Map([[user.userId, newMember(user, now)]]),
    players: [], liarId: null, category: null, word: null, liarWord: null,
    turnIndex: 0, round: 1, phaseEndsAt: now, descs: [], votes: new Map(), accusedId: null, guess: null, result: null,
    champions: [], chat: [], nextChatId: 1, updatedAt: now,
  };
  store.rooms.set(room.id, room);
  say(room, `${user.nickname} 님이 방을 만들었어요.`);
  return toView(room, user.userId, now);
};

export const joinRoom = (user: User, roomId: number): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  leaveOtherRooms(user.userId, roomId, now);
  const existing = room.members.get(user.userId);
  if (existing) { existing.lastSeen = now; return toView(room, user.userId, now); }
  if (room.members.size >= LIAR_MAX_PLAYERS) throw new LiarGameError(`방이 꽉 찼어요. (최대 ${LIAR_MAX_PLAYERS}명)`, 409);
  room.members.set(user.userId, newMember(user, now));
  say(room, inGame(room) ? `${user.nickname} 님이 들어왔어요. 다음 판부터 참여해요.` : `${user.nickname} 님이 들어왔어요.`);
  room.updatedAt = now;
  return toView(room, user.userId, now);
};

export const leaveRoom = (userId: number, roomId: number) => {
  const room = store.rooms.get(roomId);
  if (!room) return;
  removeMember(room, userId, Date.now());
  room.updatedAt = Date.now();
  if (room.members.size === 0) store.rooms.delete(room.id);
};

export const syncRoom = (userId: number, roomId: number): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  return toView(room, userId, now);
};

// topics: DB에서 읽은 주제 목록 (lib/liarTopics.ts getLiarTopics) — route에서 넘겨준다
export const setSettings = (userId: number, roomId: number, input: Partial<LiarSettings>, topics: LiarTopicMap): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  if (room.hostId !== userId) throw new LiarGameError("방장만 바꿀 수 있어요.", 403);
  if (inGame(room)) throw new LiarGameError("게임 중에는 바꿀 수 없어요.", 409);
  if (input.category !== undefined) {
    if (!isCategoryChoice(input.category, topics)) throw new LiarGameError("없는 주제예요.");
    room.settings.category = input.category;
  }
  if (input.rounds !== undefined) room.settings.rounds = input.rounds === 2 ? 2 : 1;
  if (input.fool !== undefined) room.settings.fool = input.fool === true;
  room.updatedAt = now;
  return toView(room, userId, now);
};

export const startGame = (userId: number, roomId: number, topics: LiarTopicMap): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  if (room.hostId !== userId) throw new LiarGameError("방장만 시작할 수 있어요.", 403);
  if (inGame(room)) throw new LiarGameError("이미 진행 중이에요.", 409);
  if (room.members.size < LIAR_MIN_PLAYERS) throw new LiarGameError(`${LIAR_MIN_PLAYERS}명 이상 모여야 시작할 수 있어요.`);
  const waiting = [...room.members.values()].filter(m => m.userId !== room.hostId && !m.ready);
  if (waiting.length) throw new LiarGameError(`${waiting.map(m => m.nickname).join(", ")} 님이 아직 준비 완료를 누르지 않았어요.`, 409);
  // 고른 주제가 그새 지워졌거나 제시어가 모자라면 시작하지 않는다 (준비 상태는 그대로)
  const names = Object.keys(topics);
  if (!names.length) throw new LiarGameError("쓸 수 있는 주제가 없어요. 운영진에게 주제를 추가해 달라고 해 주세요.", 409);
  if (room.settings.category !== "random" && !isCategoryChoice(room.settings.category, topics)) {
    throw new LiarGameError(`'${room.settings.category}' 주제는 지금 쓸 수 없어요. 다른 주제를 골라 주세요.`, 409);
  }
  for (const m of room.members.values()) m.ready = m.autoReady === true; // 다음 판은 다시 준비 (자동 준비를 켠 사람은 바로 준비 완료)

  // 지난 판에 최종 우승자가 나왔으면 모두 0점부터 새로
  if (room.champions?.length) {
    for (const m of room.members.values()) m.score = 0;
    room.champions = [];
    say(room, "새 게임! 모두 0점부터 시작해요.");
  }

  const category = room.settings.category === "random" ? pick(names) : room.settings.category;
  const words = shuffle(topics[category]);
  room.players = shuffle([...room.members.keys()]);
  room.liarId = pick(room.players);
  room.category = category;
  room.word = words[0];
  room.liarWord = room.settings.fool ? words[1] : null;
  room.turnIndex = 0;
  room.round = 1;
  room.descs = [];
  room.votes.clear();
  room.accusedId = null;
  room.guess = null;
  room.result = null;
  room.status = "describe";
  room.phaseEndsAt = now + DESC_MS;
  room.updatedAt = now;
  say(room, `게임 시작! 주제는 '${category}'. 순서대로 제시어에 대한 힌트를 한마디씩 적어 주세요.`);
  return toView(room, userId, now);
};

/** 준비 완료 / 준비 취소 (방장 말고 모두, 대기실 · 결과 화면에서) */
export const setReady = (userId: number, roomId: number, ready: boolean): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  if (inGame(room)) throw new LiarGameError("게임 중이에요.", 409);
  m.ready = ready;
  if (ready) say(room, `${m.nickname} 님 준비 완료!`);
  room.updatedAt = now;
  return toView(room, userId, now);
};

/** 자동 준비 켜기 / 끄기 (사람마다). 켜 두면 판이 끝날 때마다 준비 완료 상태로 돌아온다 */
export const setAutoReady = (userId: number, roomId: number, on: boolean): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  m.autoReady = on;
  if (on && !inGame(room) && !m.ready) { m.ready = true; say(room, `${m.nickname} 님 준비 완료!`); }
  room.updatedAt = now;
  return toView(room, userId, now);
};

export const describe = (userId: number, roomId: number, text: unknown): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  if (room.status !== "describe") throw new LiarGameError("지금은 설명 시간이 아니에요.", 409);
  if (room.players[room.turnIndex] !== userId) throw new LiarGameError("내 차례가 아니에요.", 409);
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, DESC_MAX_LEN);
  if (!clean) throw new LiarGameError("설명을 적어 주세요.");
  if (room.word && !room.settings.fool && userId !== room.liarId && sameWord(clean, room.word)) {
    throw new LiarGameError("제시어를 그대로 말하면 안 돼요!");
  }
  room.descs.push({ userId, text: clean, round: room.round });
  say(room, clean, "desc", m);
  nextTurn(room, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

export const chat = (userId: number, roomId: number, text: unknown): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  const m = getMember(room, userId);
  m.lastSeen = now;
  advance(room, now);
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, CHAT_MAX_LEN);
  if (!clean) throw new LiarGameError("내용을 적어 주세요.");
  if (now - m.lastChatAt < CHAT_GAP_MS) throw new LiarGameError("조금 천천히 보내 주세요.", 429);
  m.lastChatAt = now;
  say(room, clean, "chat", m);
  room.updatedAt = now;
  return toView(room, userId, now);
};

export const vote = (userId: number, roomId: number, target: number): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  if (room.status !== "vote") throw new LiarGameError("투표 시간이 아니에요.", 409);
  if (!room.players.includes(userId)) throw new LiarGameError("이번 판에 참여하지 않았어요.", 403);
  if (!room.players.includes(target)) throw new LiarGameError("그 사람에게는 투표할 수 없어요.");
  if (target === userId) throw new LiarGameError("자기 자신에게는 투표할 수 없어요.");
  const first = !room.votes.has(userId);
  room.votes.set(userId, target); // 시간 안에는 바꿀 수 있다
  if (first) say(room, `${nick(room, userId)} 님이 투표했어요. (${room.votes.size}/${room.players.length})`);
  if (room.players.every(p => room.votes.has(p))) tally(room, now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

export const guessWord = (userId: number, roomId: number, text: unknown): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  getMember(room, userId).lastSeen = now;
  advance(room, now);
  if (room.status !== "guess") throw new LiarGameError("지금은 맞힐 수 없어요.", 409);
  if (userId !== room.liarId) throw new LiarGameError("라이어만 맞힐 수 있어요.", 403);
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  if (!clean) throw new LiarGameError("제시어를 적어 주세요.");
  room.guess = clean;
  say(room, `라이어의 답: ${clean}`);
  endGame(room, sameWord(clean, room.word!), sameWord(clean, room.word!) ? "guessed" : "caught", now);
  room.updatedAt = now;
  return toView(room, userId, now);
};

/** 방장: 결과 화면에서 대기실로 (설정을 바꾸고 싶을 때) */
export const backToLobby = (userId: number, roomId: number): LiarRoomView => {
  const now = Date.now();
  const room = getRoom(roomId);
  advance(room, now);
  if (room.hostId !== userId) throw new LiarGameError("방장만 할 수 있어요.", 403);
  if (room.status !== "done") throw new LiarGameError("판이 끝난 뒤에 할 수 있어요.", 409);
  room.status = "lobby";
  room.updatedAt = now;
  return toView(room, userId, now);
};
