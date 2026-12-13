// =============================================================
// 경품뽑기: 서버/화면이 함께 쓰는 설정
// - 20 × 20 = 400칸, 한 번 뽑을 때 100P 차감
// - 1등 1개 · 2등 2개 · 3등 3개 · 4등 5개 · 5등 10개, 나머지는 꽝
// - 3 · 4등은 포인트 바로 지급, 5등은 가챠 쿠폰으로 저장(사용처는 나중에), 1 · 2등은 운영진이 직접 전달
// =============================================================

export const LOTTERY_GRID = 20;
export const LOTTERY_CELLS = LOTTERY_GRID * LOTTERY_GRID;
export const LOTTERY_COST = 100;

export type LotteryPrizeRank = 1 | 2 | 3 | 4 | 5;
export type LotteryPrize = {
  rank: LotteryPrizeRank;
  name: string;
  count: number;
  color: string;
  reward: "manual" | "points" | "gacha"; // manual = 운영진이 직접 전달
  points?: number;
};

export const LOTTERY_PRIZES: readonly LotteryPrize[] = [
  { rank: 1, name: "배민쿠폰 3만원", count: 1, color: "#ffcf40", reward: "manual" },
  { rank: 2, name: "커피쿠폰", count: 2, color: "#c9d4e6", reward: "manual" },
  { rank: 3, name: "포인트 500P 지급", count: 3, color: "#e59a5c", reward: "points", points: 500 },
  { rank: 4, name: "포인트 150P 지급", count: 5, color: "#6fc3a1", reward: "points", points: 150 },
  { rank: 5, name: "가챠 쿠폰", count: 10, color: "#b48cf2", reward: "gacha" },
];

export const prizeOf = (rank: number) => LOTTERY_PRIZES.find(p => p.rank === rank) ?? null;

/** 판 상태 (GET 응답) */
export type LotteryState = {
  boardId: number;
  boardNo: number; // 몇 번째 판인지
  closed: boolean; // 400칸 다 뽑힘
  /** 뽑힌 칸: [칸 번호, 등수(0=꽝), 닉네임] */
  drawn: [number, number, string][];
  remaining: Record<LotteryPrizeRank, number>;
  me: { points: number | null; gacha: number; wins: { id: number; rank: number; status: "pending" | "done"; createdAt: string }[] };
  recent: { id: number; rank: number; nickname: string; status: "pending" | "done"; createdAt: string }[];
  /** 운영진만: 아직 전달 안 한 1 · 2등 */
  pending?: { id: number; rank: number; nickname: string; createdAt: string }[];
};
