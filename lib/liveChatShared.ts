// =============================================================
// 관전 채팅 (고스톱 · 오목 · 장기): 서버 · 화면이 함께 쓰는 타입 · 상수
// - 방에 들어와 있는 사람(대국자 · 관전자)이 모두 읽고 쓸 수 있다. 관전자 글에는 '관전' 표시가 붙는다.
// - 서버 메모리에만 둔다 (lib/liveChat.ts). 방이 없어지면 채팅도 사라진다.
// =============================================================

export type ChatGame = "gostop" | "omok" | "janggi";
export const CHAT_GAMES: readonly ChatGame[] = ["gostop", "omok", "janggi"];
export const isChatGame = (v: unknown): v is ChatGame => CHAT_GAMES.includes(v as ChatGame);

export type LiveChatMessage = {
  id: number;
  userId: number;
  nickname: string;
  text: string;
  at: number; // 서버 시각 (ms)
  spectator: boolean; // 쓸 때 관전자였나
};

export const LIVE_CHAT_MAX_LEN = 120; // 한 번에 쓸 수 있는 글자 수
export const LIVE_CHAT_KEEP = 100; // 방마다 남겨 두는 최근 메시지 수
export const LIVE_CHAT_GAP_MS = 600; // 도배 방지: 같은 사람이 이 간격 안에 다시 쓰면 막는다
export const LIVE_CHAT_POLL_MS = 1500; // 화면이 새 메시지를 가져오는 간격
