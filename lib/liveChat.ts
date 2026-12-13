// =============================================================
// 관전 채팅 (서버 메모리) — 고스톱 · 오목 · 장기 방마다 하나
// - 방 상태는 각 게임 모듈이 globalThis 에 둔 store(__gostopStore · __omokStore · __janggiStore)에서 읽는다.
//   방에 들어와 있는(members) 사람만 읽고 쓸 수 있고, 닉네임 · 대국자 여부도 거기서 가져온다 (화면이 보낸 값은 안 믿는다).
// - 방이 없어지면 다음에 부를 때 채팅도 지운다.
// =============================================================

import { LIVE_CHAT_GAP_MS, LIVE_CHAT_KEEP, LIVE_CHAT_MAX_LEN, type ChatGame, type LiveChatMessage } from "./liveChatShared";

type GameRoom = { members: Map<number, { nickname: string }>; seats: unknown };
type GameStore = { rooms: Map<number, GameRoom> };
type ChatRoom = { messages: LiveChatMessage[]; lastAt: Map<number, number> };

const g = globalThis as unknown as {
  __gostopStore?: GameStore; __omokStore?: GameStore; __janggiStore?: GameStore;
  __liveChat?: { rooms: Map<string, ChatRoom>; nextId: number };
};
const chat = g.__liveChat ?? (g.__liveChat = { rooms: new Map(), nextId: 1 });

export class LiveChatError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const gameRoom = (game: ChatGame, roomId: number): GameRoom | undefined => {
  const s = game === "gostop" ? g.__gostopStore : game === "omok" ? g.__omokStore : g.__janggiStore;
  return s?.rooms.get(roomId);
};

const isSeated = (room: GameRoom, userId: number) => {
  const seats = room.seats;
  const list = Array.isArray(seats) ? seats : seats && typeof seats === "object" ? Object.values(seats) : [];
  return list.includes(userId);
};

/** 방과 내가 그 방에 있는지 확인. 방이 없으면 채팅도 지운다 */
const open = (game: ChatGame, roomId: number, userId: number) => {
  const key = `${game}:${roomId}`;
  const room = gameRoom(game, roomId);
  if (!room) { chat.rooms.delete(key); throw new LiveChatError("방이 없어요.", 404); }
  const me = room.members.get(userId);
  if (!me) throw new LiveChatError("방에 참가하지 않았어요.", 403);
  let c: ChatRoom | undefined = chat.rooms.get(key);
  if (!c) { c = { messages: [], lastAt: new Map() }; chat.rooms.set(key, c); }
  return { room, me, c };
};

/** after 보다 새 메시지 (after 가 없으면 최근 전부) */
export const readChat = (game: ChatGame, roomId: number, userId: number, after = 0): LiveChatMessage[] => {
  const { c } = open(game, roomId, userId);
  return after > 0 ? c.messages.filter(m => m.id > after) : c.messages.slice();
};

export const postChat = (game: ChatGame, roomId: number, userId: number, raw: unknown): LiveChatMessage => {
  const { room, me, c } = open(game, roomId, userId);
  const text = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, LIVE_CHAT_MAX_LEN);
  if (!text) throw new LiveChatError("내용을 입력해 주세요.");
  const now = Date.now();
  if (now - (c.lastAt.get(userId) ?? 0) < LIVE_CHAT_GAP_MS) throw new LiveChatError("조금 천천히 써 주세요.", 429);
  c.lastAt.set(userId, now);
  const msg: LiveChatMessage = { id: chat.nextId++, userId, nickname: me.nickname, text, at: now, spectator: !isSeated(room, userId) };
  c.messages.push(msg);
  if (c.messages.length > LIVE_CHAT_KEEP) c.messages.splice(0, c.messages.length - LIVE_CHAT_KEEP);
  return msg;
};
