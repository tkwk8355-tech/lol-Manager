// =============================================================
// 보드게임 · 스플렌더: 서버 · 화면이 함께 쓰는 카드 목록 · 규칙 · 타입
// - 실제 진행(섞기 · 차례 · 정산)은 lib/splendorEngine.ts (서버 전용)
// - 보석 5색: 흰(다이아) · 파랑(사파이어) · 초록(에메랄드) · 빨강(루비) · 검정(오닉스) + 황금(조커)
// - 개발 카드 90장(1단계 40 · 2단계 30 · 3단계 20) + 귀족 10장. 원작 구성 그대로.
// =============================================================

export const GEMS = ["white", "blue", "green", "red", "black"] as const;
export type Gem = (typeof GEMS)[number];
export type TokenColor = Gem | "gold";
export const TOKEN_COLORS: readonly TokenColor[] = [...GEMS, "gold"];

export type Gems = Record<Gem, number>;
export type Tokens = Record<TokenColor, number>;
export type Tier = 1 | 2 | 3;
export const TIERS: readonly Tier[] = [3, 2, 1]; // 화면 위에서부터

export type SplendorCard = { id: number; tier: Tier; bonus: Gem; points: number; cost: Gems };
export type SplendorNoble = { id: number; points: number; need: Gems };

export const GEM_LABEL: Record<TokenColor, string> = {
  white: "다이아", blue: "사파이어", green: "에메랄드", red: "루비", black: "오닉스", gold: "황금",
};

// ------------------------------------------------------------ 규칙 숫자

export const SPLENDOR_MIN_PLAYERS = 2;
export const SPLENDOR_MAX_PLAYERS = 4;
export const WIN_POINTS = 15; // 누가 15점에 닿으면 그 바퀴까지만 하고 끝
export const MAX_TOKENS = 10; // 차례가 끝날 때 손에 들 수 있는 토큰 수
export const MAX_RESERVED = 3; // 찜(예약)해 둘 수 있는 카드 수
export const GOLD_TOKENS = 5;
export const TAKE_TWO_MIN = 4; // 같은 색 2개는 은행에 그 색이 4개 이상일 때만
export const BOARD_SLOTS = 4; // 단계마다 펼쳐 두는 카드 수

/** 사람 수에 따른 보석(색깔마다) 토큰 수 */
export const gemTokensFor = (players: number) => (players <= 2 ? 4 : players === 3 ? 5 : 7);

// ------------------------------------------------------------ 카드 목록

const G = (w = 0, b = 0, g = 0, r = 0, k = 0): Gems => ({ white: w, blue: b, green: g, red: r, black: k });

// [단계, 보너스 색, 점수, 흰, 파, 초, 빨, 검]
type Row = [Tier, Gem, number, number, number, number, number, number];
const CARD_ROWS: Row[] = [
  // ---- 1단계 (40장)
  [1, "black", 0, 1, 1, 1, 1, 0], [1, "black", 0, 1, 2, 1, 1, 0], [1, "black", 0, 2, 2, 0, 1, 0], [1, "black", 0, 0, 0, 1, 3, 1],
  [1, "black", 0, 0, 0, 2, 1, 0], [1, "black", 0, 2, 0, 2, 0, 0], [1, "black", 0, 0, 0, 3, 0, 0], [1, "black", 1, 0, 4, 0, 0, 0],
  [1, "blue", 0, 1, 0, 1, 1, 1], [1, "blue", 0, 1, 0, 1, 2, 1], [1, "blue", 0, 1, 0, 2, 2, 0], [1, "blue", 0, 0, 1, 3, 1, 0],
  [1, "blue", 0, 1, 0, 0, 0, 2], [1, "blue", 0, 0, 0, 2, 0, 2], [1, "blue", 0, 0, 0, 0, 0, 3], [1, "blue", 1, 0, 0, 0, 4, 0],
  [1, "white", 0, 0, 1, 1, 1, 1], [1, "white", 0, 0, 1, 2, 1, 1], [1, "white", 0, 0, 2, 2, 0, 1], [1, "white", 0, 3, 1, 0, 0, 1],
  [1, "white", 0, 0, 0, 0, 2, 1], [1, "white", 0, 0, 2, 0, 0, 2], [1, "white", 0, 0, 3, 0, 0, 0], [1, "white", 1, 0, 0, 4, 0, 0],
  [1, "green", 0, 1, 1, 0, 1, 1], [1, "green", 0, 1, 1, 0, 1, 2], [1, "green", 0, 0, 1, 0, 2, 2], [1, "green", 0, 1, 3, 1, 0, 0],
  [1, "green", 0, 2, 1, 0, 0, 0], [1, "green", 0, 0, 2, 0, 2, 0], [1, "green", 0, 0, 0, 0, 3, 0], [1, "green", 1, 0, 0, 0, 0, 4],
  [1, "red", 0, 1, 1, 1, 0, 1], [1, "red", 0, 2, 1, 1, 0, 1], [1, "red", 0, 2, 0, 1, 0, 2], [1, "red", 0, 1, 0, 0, 1, 3],
  [1, "red", 0, 0, 2, 1, 0, 0], [1, "red", 0, 2, 0, 0, 2, 0], [1, "red", 0, 3, 0, 0, 0, 0], [1, "red", 1, 4, 0, 0, 0, 0],
  // ---- 2단계 (30장)
  [2, "black", 1, 3, 2, 2, 0, 0], [2, "black", 1, 3, 0, 3, 0, 2], [2, "black", 2, 0, 1, 4, 2, 0], [2, "black", 2, 0, 0, 5, 3, 0],
  [2, "black", 2, 5, 0, 0, 0, 0], [2, "black", 3, 0, 0, 0, 0, 6],
  [2, "blue", 1, 0, 2, 2, 3, 0], [2, "blue", 1, 0, 2, 3, 0, 3], [2, "blue", 2, 5, 3, 0, 0, 0], [2, "blue", 2, 2, 0, 0, 1, 4],
  [2, "blue", 2, 0, 5, 0, 0, 0], [2, "blue", 3, 0, 6, 0, 0, 0],
  [2, "white", 1, 0, 0, 3, 2, 2], [2, "white", 1, 2, 3, 0, 3, 0], [2, "white", 2, 0, 0, 1, 4, 2], [2, "white", 2, 0, 0, 0, 5, 3],
  [2, "white", 2, 0, 0, 0, 5, 0], [2, "white", 3, 6, 0, 0, 0, 0],
  [2, "green", 1, 2, 3, 0, 0, 2], [2, "green", 1, 3, 0, 2, 3, 0], [2, "green", 2, 4, 2, 0, 0, 1], [2, "green", 2, 0, 5, 3, 0, 0],
  [2, "green", 2, 0, 0, 5, 0, 0], [2, "green", 3, 0, 0, 6, 0, 0],
  [2, "red", 1, 2, 0, 0, 2, 3], [2, "red", 1, 0, 3, 0, 2, 3], [2, "red", 2, 1, 4, 2, 0, 0], [2, "red", 2, 3, 0, 0, 0, 5],
  [2, "red", 2, 0, 0, 0, 0, 5], [2, "red", 3, 0, 0, 0, 6, 0],
  // ---- 3단계 (20장)
  [3, "black", 3, 3, 3, 5, 3, 0], [3, "black", 4, 0, 0, 0, 7, 0], [3, "black", 4, 0, 0, 3, 6, 3], [3, "black", 5, 0, 0, 0, 7, 3],
  [3, "blue", 3, 3, 0, 3, 3, 5], [3, "blue", 4, 7, 0, 0, 0, 0], [3, "blue", 4, 6, 3, 0, 0, 3], [3, "blue", 5, 7, 3, 0, 0, 0],
  [3, "white", 3, 0, 3, 3, 5, 3], [3, "white", 4, 0, 0, 0, 0, 7], [3, "white", 4, 3, 0, 0, 3, 6], [3, "white", 5, 3, 0, 0, 0, 7],
  [3, "green", 3, 5, 3, 0, 3, 3], [3, "green", 4, 0, 7, 0, 0, 0], [3, "green", 4, 3, 6, 3, 0, 0], [3, "green", 5, 0, 7, 3, 0, 0],
  [3, "red", 3, 3, 5, 3, 0, 3], [3, "red", 4, 0, 0, 7, 0, 0], [3, "red", 4, 0, 3, 6, 3, 0], [3, "red", 5, 0, 0, 7, 3, 0],
];

export const SPLENDOR_CARDS: SplendorCard[] = CARD_ROWS.map(([tier, bonus, points, w, b, g, r, k], i) => ({
  id: i + 1, tier, bonus, points, cost: G(w, b, g, r, k),
}));

export const SPLENDOR_NOBLES: SplendorNoble[] = [
  G(0, 0, 4, 4, 0), G(0, 0, 0, 4, 4), G(0, 4, 4, 0, 0), G(4, 4, 0, 0, 0), G(4, 0, 0, 0, 4),
  G(3, 3, 0, 0, 3), G(3, 3, 3, 0, 0), G(3, 0, 0, 3, 3), G(0, 3, 3, 3, 0), G(0, 0, 3, 3, 3),
].map((need, i) => ({ id: 101 + i, points: 3, need }));

// ------------------------------------------------------------ 계산 (화면 · 서버 공용)

export const emptyGems = (): Gems => G();
export const emptyTokens = (): Tokens => ({ ...G(), gold: 0 });
export const tokenTotal = (t: Tokens) => TOKEN_COLORS.reduce((s, c) => s + t[c], 0);

/** 산 카드들의 보너스(영구 할인) 색깔별 개수 */
export const bonusOf = (cards: SplendorCard[]): Gems => {
  const b = emptyGems();
  for (const c of cards) b[c.bonus]++;
  return b;
};

/**
 * 이 카드를 살 때 실제로 내야 하는 토큰. 못 사면 null.
 * 보너스로 먼저 깎고, 남은 건 그 색 토큰 → 모자라면 황금으로 채운다.
 */
export const paymentFor = (card: SplendorCard, tokens: Tokens, bonus: Gems): Tokens | null => {
  const pay = emptyTokens();
  let goldNeed = 0;
  for (const g of GEMS) {
    const need = Math.max(0, card.cost[g] - bonus[g]);
    const use = Math.min(need, tokens[g]);
    pay[g] = use;
    goldNeed += need - use;
  }
  if (goldNeed > tokens.gold) return null;
  pay.gold = goldNeed;
  return pay;
};

/** 귀족이 찾아오는 조건: 보너스(산 카드)만으로 필요 개수를 채웠는지 */
export const nobleVisits = (noble: SplendorNoble, bonus: Gems) => GEMS.every(g => bonus[g] >= noble.need[g]);

/**
 * 토큰 가져오기가 규칙에 맞는지. 맞으면 null, 아니면 이유.
 * - 서로 다른 색 3개 (은행에 남은 색이 3가지 미만이면 남은 만큼만)
 * - 같은 색 2개 (은행에 그 색이 4개 이상일 때)
 */
export const takeProblem = (pick: Gem[], bank: Tokens): string | null => {
  if (pick.length === 0) return "가져올 보석을 골라 주세요.";
  if (pick.some(g => !GEMS.includes(g))) return "황금은 직접 가져올 수 없어요. 카드를 찜하면 받아요.";
  if (pick.length === 2 && pick[0] === pick[1]) {
    return bank[pick[0]] >= TAKE_TWO_MIN ? null : `같은 색 2개는 은행에 그 색이 ${TAKE_TWO_MIN}개 이상 있을 때만 가져올 수 있어요.`;
  }
  if (new Set(pick).size !== pick.length) return "서로 다른 색 3개, 또는 같은 색 2개만 가져올 수 있어요.";
  if (pick.length > 3) return "한 번에 3개까지만 가져올 수 있어요.";
  if (pick.some(g => bank[g] < 1)) return "은행에 없는 색이 있어요.";
  const available = GEMS.filter(g => bank[g] > 0).length;
  if (pick.length < Math.min(3, available)) return `서로 다른 색 ${Math.min(3, available)}개를 골라 주세요.`;
  return null;
};

// ------------------------------------------------------------ 화면에 보내는 모양

/** 다른 사람이 덱에서 몰래 찜한 카드는 단계만 보인다 */
export type ReservedView = { card: SplendorCard; hidden?: false } | { hidden: true; tier: Tier };

export type SplendorPlayerView = {
  userId: number;
  tokens: Tokens;
  bonus: Gems;
  points: number;
  cardCount: number;
  reserved: ReservedView[];
  nobles: SplendorNoble[];
  gone: boolean; // 게임 중에 나간 사람
};

export type SplendorPhase = "move" | "discard";

export type SplendorView = {
  order: number[];
  turnUserId: number | null;
  phase: SplendorPhase;
  finalRound: boolean; // 누가 15점에 닿아서 이번 바퀴가 마지막
  round: number;
  bank: Tokens;
  board: Record<Tier, (SplendorCard | null)[]>;
  deckCount: Record<Tier, number>;
  nobles: SplendorNoble[];
  players: SplendorPlayerView[];
  lastMove: { userId: number; text: string; cardId?: number; seq: number } | null;
  winners: number[];
};
