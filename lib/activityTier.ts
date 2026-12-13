// =============================================================
// 활동티어: 화면 · 서버가 함께 쓰는 등급표와 '활동 점수에 들어가는 포인트 종류'
// - 활동 점수 = 경기 참여(파티 · 내전)로 번 포인트 + 외전 · 생일 포인트 + 운영진 조정(activity_adjust_logs)
// - 외전: 수동 지급(manual) 중 사유에 '외전'이 들어간 것
// - 생일: 생일 보너스 자동 지급(birthday 종류, app/api/stats 에서 하루 한 번 20P)
// - 포인트를 써도(상점 · 경품뽑기 · 방꾸미기 · 가챠) 활동 점수는 줄지 않는다.
// - 그 밖의 수동 지급 · 이벤트 · 미니게임 보상 · 오목/장기/고스톱 판돈 · 경품 당첨은 넣지 않는다.
// - point_logs 에 남아 있는 기록으로 계산하므로, 예전 기록도 자동으로 들어간다 (따로 옮겨 담을 필요 없음).
// - 종류를 바꾸고 싶으면 ACTIVITY_POINT_TYPES 만 고치면 된다.
// =============================================================

export const ACTIVITY_TIERS = [
  { min: 3300, label: "C", name: "챌린저", color: "#d9a441" },
  { min: 2800, label: "M", name: "마스터", color: "#9d4dc3" },
  { min: 2300, label: "D", name: "다이아", color: "#4f7bd0" },
  { min: 1800, label: "E", name: "에메랄드", color: "#2f9e6b" },
  { min: 1300, label: "P", name: "플래티넘", color: "#3aa6a0" },
  { min: 800, label: "G", name: "골드", color: "#cf9b41" },
  { min: 300, label: "S", name: "실버", color: "#7e93a3" },
  { min: 0, label: "B", name: "브론즈", color: "#8c5230" },
] as const;

export type ActivityTier = (typeof ACTIVITY_TIERS)[number];

export const activityTierOf = (score: number): ActivityTier =>
  ACTIVITY_TIERS.find(t => score >= t.min) ?? ACTIVITY_TIERS[ACTIVITY_TIERS.length - 1];

/** 다음 등급까지 남은 점수 (최고 등급이면 null) */
export const nextActivityTier = (score: number): { tier: ActivityTier; left: number } | null => {
  const idx = ACTIVITY_TIERS.findIndex(t => score >= t.min);
  if (idx <= 0) return null;
  const next = ACTIVITY_TIERS[idx - 1];
  return { tier: next, left: next.min - score };
};

/** 활동 점수에 들어가는 포인트: 경기 참여(파티 칼바람 · 일반 · 자유랭크 · 솔로랭크, 내전)만 */
export const ACTIVITY_POINT_TYPES = ["aram", "normal", "flex", "solo", "scrim"] as const;
/** 수동 지급 중 활동 점수에 넣는 것: 사유에 이 말이 들어가면 들어간다 */
export const ACTIVITY_MANUAL_KEYWORDS = ["외전"] as const;
/** 통째로 활동 점수에 넣는 그 밖의 종류: 생일 보너스 */
export const ACTIVITY_EXTRA_TYPES = ["birthday"] as const;
export const isActivityManualComment = (comment: string) => ACTIVITY_MANUAL_KEYWORDS.some(k => comment.includes(k));

/** 화면에 보내는 한 사람의 활동 점수 */
export type ActivityRow = {
  id: number;
  nickname: string;
  score: number; // 활동 점수 (= gamePoints + bonusPoints + adjust, 0 아래로는 안 내려감)
  gamePoints: number; // 경기 참여로 번 포인트
  bonusPoints: number; // 외전(수동 지급) + 생일 보너스 포인트
  adjust: number; // 운영진 조정 합계
  aramGames: number; // 칼바람 판수 (증바람 포함 — 증바람 파티도 point_logs 에 'aram' 으로 기록됨)
  normalGames: number; // 일반 판수
  flexGames: number; // 자유랭크 판수
  soloGames: number; // 솔로랭크 판수
  scrimGames: number; // 내전 참여 횟수
};

export type ActivityAdjustLog = { id: number; delta: number; comment: string; createdAt: string; givenBy: string | null };

/** 활동 점수에 들어간 포인트 기록 한 줄 (상세 팝업용) */
export type ActivityEarnLog = {
  id: number;
  kind: "game" | "bonus"; // game: 파티 · 내전 / bonus: 외전 · 생일
  type: string; // point_logs.type
  points: number;
  games: number;
  comment: string;
  createdAt: string;
};
