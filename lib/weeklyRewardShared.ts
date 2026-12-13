// 미니게임 주간 순위 보상: 서버 · 화면이 함께 쓰는 상수와 타입 (lib/weeklyReward.ts 참고)

export const WEEKLY_REWARD_POINTS = [50, 30, 10] as const; // 1등 · 2등 · 3등

export const WEEKLY_REWARD_GAMES = {
  aim: "에임 연습",
  tetris: "테트리스 40줄",
  apple: "사과게임",
  bamboo: "죽림고수",
  memory: "카드 짝 맞추기",
  sichuan: "사천성",
  spot: "틀린그림 찾기",
  crossy: "길건너기",
  suika: "수박게임",
  blockblast: "블록블라스트",
  minesweeper: "지뢰찾기",
} as const;
export type WeeklyGame = keyof typeof WEEKLY_REWARD_GAMES;
export const isWeeklyGame = (v: unknown): v is WeeklyGame => typeof v === "string" && v in WEEKLY_REWARD_GAMES;

export type WeeklyWinner = { place: number; userId: number; nickname: string; points: number };

export const WEEKLY_REWARD_TEXT = `매주 월요일 0시 초기화 · 1등 ${WEEKLY_REWARD_POINTS[0]}P · 2등 ${WEEKLY_REWARD_POINTS[1]}P · 3등 ${WEEKLY_REWARD_POINTS[2]}P`;
