// =============================================================
// 보드게임 방: 서버 · 화면이 함께 쓰는 게임 목록 · 타입 (lib/boardgameGame.ts 참고)
// - 방을 만들 때 어떤 보드게임을 할지 고른다. 스플렌더 · 정글 포커 · 도둑 잡기 · 지구 한 바퀴.
// - 새 보드게임을 넣으려면: BOARD_GAMES 에 한 줄 + lib/<게임>Engine.ts + 화면 컴포넌트,
//   그리고 boardgameGame.ts / BoardgameGame.tsx 의 game 분기에 연결한다.
// =============================================================

import type { SplendorView } from "./splendorShared";
import { SPLENDOR_MAX_PLAYERS, SPLENDOR_MIN_PLAYERS } from "./splendorShared";
import type { JungleView } from "./jungleShared";
import { JUNGLE_ENABLED, JUNGLE_MAX_PLAYERS, JUNGLE_MIN_PLAYERS } from "./jungleShared";
import type { MysteryView } from "./mysteryShared";
import { MYSTERY_MAX_PLAYERS, MYSTERY_MIN_PLAYERS } from "./mysteryShared";
import type { LandView } from "./landShared";
import { LAND_MAX_PLAYERS, LAND_MIN_PLAYERS } from "./landShared";

export type BoardGameId = "splendor" | "jungle" | "mystery" | "land";

export type BoardGameInfo = {
  id: BoardGameId;
  title: string;
  icon: string;
  desc: string;
  min: number;
  max: number;
  minutes: string; // 대략 걸리는 시간
  art: string[]; // 대기실에 띄우는 그림 (이모지 3개)
  soon?: boolean; // 만드는 중: 고를 수는 없고 '패치 예정'으로 보인다
  /** 처음 하는 사람을 위한 규칙 설명 영상 (유튜브) */
  video?: { id: string; title: string; channel: string };
};

export const BOARD_GAMES: BoardGameInfo[] = [
  {
    id: "splendor", title: "스플렌더", icon: "💎",
    desc: "보석 토큰을 모아 개발 카드를 사고, 귀족을 불러 15점을 먼저 넘기면 승리",
    min: SPLENDOR_MIN_PLAYERS, max: SPLENDOR_MAX_PLAYERS, minutes: "20~40분", art: ["💎", "💍", "👑"],
    video: { id: "3Y-VZ3pCSlw", title: "스플렌더 보드게임 하는 법 | 3분게임요리", channel: "보드라이브 BoardLiveGame" },
  },
  {
    id: "jungle", title: "정글 포커", icon: "🐺", soon: !JUNGLE_ENABLED,
    desc: "정글 몬스터 카드를 건네며 이름을 말해요 · 거짓말을 맞히거나 넘기고, 같은 몬스터 4장이 쌓이면 패배",
    min: JUNGLE_MIN_PLAYERS, max: JUNGLE_MAX_PLAYERS, minutes: "10~20분", art: ["🐉", "🃏", "👑"],
  },
  {
    id: "mystery", title: "도둑 잡기", icon: "🏮",
    desc: "야시장에서 사라진 비법 소스! 누가 · 무엇으로 · 어디에 숨겼는지 먼저 밝히면 승리",
    min: MYSTERY_MIN_PLAYERS, max: MYSTERY_MAX_PLAYERS, minutes: "20~40분", art: ["🏮", "🔍", "🤫"],
  },
  {
    id: "land", title: "지구 한 바퀴", icon: "🌏",
    desc: "주사위를 굴려 세계를 돌며 나라를 사고 건물을 올려요 · 통행료를 받아 가장 큰 부자가 되면 승리",
    min: LAND_MIN_PLAYERS, max: LAND_MAX_PLAYERS, minutes: "15~30분", art: ["🎲", "🌏", "🗼"],
  },
];

export const boardGameInfo = (id: BoardGameId) => BOARD_GAMES.find(g => g.id === id) ?? BOARD_GAMES[0];
export const isBoardGameId = (v: unknown): v is BoardGameId => BOARD_GAMES.some(g => g.id === v);

/** 방 최대 인원 (모든 보드게임 중 가장 많은 인원) — 알림 띠 표시용 */
export const BOARDGAME_ROOM_MAX = Math.max(...BOARD_GAMES.map(g => g.max));

/** 한 차례 제한 시간. 넘기면 자동으로 차례를 넘긴다 */
export const TURN_MS = 90_000;
/** 토큰 돌려주기(10개 넘었을 때)는 최소 이만큼은 준다 */
export const DISCARD_MIN_MS = 20_000;
export const CHAT_MAX_LEN = 80;

export class BoardgameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type BoardgameStatus = "lobby" | "playing" | "done";
export type BoardgameEndReason = "finished" | "tooFew";

export type BoardgameChat = { id: number; userId: number | null; nickname: string; text: string; at: number; kind: "chat" | "move" | "system" };

export type BoardgameMemberView = { userId: number; nickname: string; ready: boolean; playing: boolean };

export type BoardgameRoomSummary = {
  id: number; name: string; host: string; game: BoardGameId; status: BoardgameStatus; memberCount: number; max: number;
};

export type BoardgameRoomView = {
  id: number;
  name: string;
  game: BoardGameId;
  hostId: number;
  status: BoardgameStatus;
  max: number;
  members: BoardgameMemberView[];
  turnEndsAt: number;
  turnMs: number;
  endReason: BoardgameEndReason | null;
  splendor: SplendorView | null;
  jungle: JungleView | null;
  mystery: MysteryView | null;
  land: LandView | null;
  chat: BoardgameChat[];
  serverNow: number;
};

export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
