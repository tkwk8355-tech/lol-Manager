// =============================================================
// 끝말잇기: 서버 · 화면이 함께 쓰는 상수 · 규칙 · 타입 (lib/wordchainGame.ts 참고)
// - 단어 사전(lib/wordchainWords.ts)은 크니까 여기서 불러오지 않는다. 화면은 이 파일만 쓴다.
// =============================================================

export const WORDCHAIN_MIN_PLAYERS = 2;
export const WORDCHAIN_MAX_PLAYERS = 6;
export const WORD_MIN_LEN = 2;
export const WORD_MAX_LEN = 5;
export const WIN_OPTIONS = [1, 2, 3, 5, 7, 10] as const; // 방 만들 때 고르는 '몇 번 이기면 우승'
export const DEFAULT_WIN_TARGET = 3;
export const CHAT_MAX_LEN = 80;
export const ROUND_BREAK_MS = 4_000; // 한 라운드가 끝나고 다음 라운드까지 쉬는 시간

// 한 사람 차례 시간: 처음 15초, 단어가 5개 이어질 때마다 1초씩 줄어서 최소 6초
export const TURN_START_MS = 15_000;
export const TURN_MIN_MS = 6_000;
export const TURN_STEP_EVERY = 5;
export const turnMsFor = (wordsInRound: number) =>
  Math.max(TURN_MIN_MS, TURN_START_MS - Math.floor(wordsInRound / TURN_STEP_EVERY) * 1000);

export class WordchainGameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// ------------------------------------------------------------ 한글 규칙

const BASE = 0xac00;
const isSyllable = (ch: string) => { const c = ch.charCodeAt(0); return c >= BASE && c <= 0xd7a3; };
export const isHangulWord = (w: string) => w.length > 0 && [...w].every(isSyllable);

/** 단어 입력 정리: 띄어쓰기 없애기 */
export const cleanWord = (raw: unknown) => String(raw ?? "").replace(/\s+/g, "").trim();

// 두음법칙: 첫소리 ㄹ → (ㅑㅕㅖㅛㅠㅣ 앞이면 ㅇ, 아니면 ㄴ), 첫소리 ㄴ + (ㅑㅕㅖㅛㅠㅣ) → ㅇ
// 예) 력 → 역, 로 → 노, 녀 → 여, 리 → 이
const NIEUN = 2, RIEUL = 5, IEUNG = 11;
const Y_VOWELS = new Set([2, 3, 6, 7, 12, 17, 20]); // ㅑ ㅒ ㅕ ㅖ ㅛ ㅠ ㅣ

export const dueum = (ch: string): string | null => {
  if (!isSyllable(ch)) return null;
  const o = ch.charCodeAt(0) - BASE;
  const ini = Math.floor(o / 588), vow = Math.floor((o % 588) / 28), fin = o % 28;
  let next = -1;
  if (ini === RIEUL) next = Y_VOWELS.has(vow) ? IEUNG : NIEUN;
  else if (ini === NIEUN && Y_VOWELS.has(vow)) next = IEUNG;
  if (next < 0) return null;
  return String.fromCharCode(BASE + next * 588 + vow * 28 + fin);
};

/** 앞 단어 끝 글자로 시작할 수 있는 글자들 (두음법칙 포함) */
export const startCharsFor = (prevWord: string): string[] => {
  const last = prevWord[prevWord.length - 1] ?? "";
  const alt = dueum(last);
  return alt ? [last, alt] : [last];
};

// ------------------------------------------------------------ 타입

export type WordchainStatus = "lobby" | "playing" | "break" | "done";

export type WordchainChat = { id: number; userId: number | null; nickname: string; text: string; at: number; kind: "chat" | "word" | "system" };

/** 이번 라운드에 이어진 단어. userId null = 라운드 시작 제시어 */
export type ChainWord = { userId: number | null; word: string };

export type WordchainMemberView = {
  userId: number;
  nickname: string;
  wins: number; // 이번 게임(우승자가 나올 때까지)에서 이긴 라운드 수
  ready: boolean;
  playing: boolean; // 이번 게임 참가자 (게임 중에 들어오면 구경)
  alive: boolean; // 이번 라운드에서 아직 안 떨어짐
};

export type WordchainRoomSummary = {
  id: number; name: string; host: string; status: WordchainStatus; memberCount: number; winTarget: number;
};

export type WordchainEndReason = "champion" | "tooFew";

export type WordchainRoomView = {
  id: number;
  name: string;
  hostId: number;
  status: WordchainStatus;
  winTarget: number; // 이만큼 라운드를 먼저 이긴 사람이 우승
  members: WordchainMemberView[];
  order: number[]; // 이번 게임 차례 순서 (떨어진 사람 포함)
  round: number;
  turnUserId: number | null;
  turnEndsAt: number;
  turnMs: number; // 지금 차례에 주어진 시간 (막대 표시용)
  chain: ChainWord[]; // 이번 라운드 단어 (최근 것만)
  wordCount: number; // 이번 라운드에 이어진 단어 수 (제시어 빼고)
  nextChars: string[]; // 다음 단어가 시작해야 하는 글자 (두음법칙 포함)
  roundWinnerId: number | null; // 쉬는 시간: 방금 라운드 이긴 사람
  breakEndsAt: number;
  champions: number[]; // 우승자 (status done)
  endReason: WordchainEndReason | null;
  chat: WordchainChat[];
  serverNow: number;
};
