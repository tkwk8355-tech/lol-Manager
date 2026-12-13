// =============================================================
// 보드게임 · 정글 포커: 서버 · 화면이 함께 쓰는 상수 · 타입 (진행은 lib/jungleEngine.ts)
// - 정글 몬스터 카드 8종 × 8장 = 64장을 모두에게 나눠 준다.
// - 내 차례: 손패 한 장을 골라 다른 사람에게 엎어서 건네며 "이건 ○○야"라고 말한다 (거짓말 가능).
// - 받은 사람: ① 진짜다 / 거짓말이다 맞히기 → 틀린 쪽이 그 카드를 자기 앞에 펼친다
//              ② 몰래 보고 아직 안 본 다른 사람에게 다시 넘기기 (이때도 아무 이름이나 말할 수 있다)
//   마지막 사람(넘길 사람이 없으면)은 꼭 맞혀야 한다.
// - 카드를 펼치게 된 사람이 다음에 건넨다. 같은 몬스터가 앞에 4장 쌓이면 그 사람이 진다.
//   건넬 차례인데 손패가 없어도 진다. 진 사람 1명이 나오면 판이 끝난다.
// =============================================================

/** 공개 전이면 false — 방 만들기에서 '패치 예정'으로 막는다 */
export const JUNGLE_ENABLED = true;

export const JUNGLE_MIN_PLAYERS = 3;
export const JUNGLE_MAX_PLAYERS = 6;
export const JUNGLE_COPIES = 8; // 몬스터마다 카드 수
export const JUNGLE_LOSE_COUNT = 4; // 같은 몬스터가 앞에 이만큼 쌓이면 패배
export const JUNGLE_GIVE_MS = 60_000; // 건네기 제한 시간
export const JUNGLE_RESPOND_MS = 45_000; // 받은 카드에 답하기 제한 시간

export type JungleMonster = { name: string; short: string; icon: string; color: string; deep: string };

/** 카드 8종 (번호 = 배열 순서). 색은 카드 앞면 바탕 */
export const JUNGLE_MONSTERS: JungleMonster[] = [
  { name: "칼날부리", short: "칼날부리", icon: "🐦", color: "#7fb8ff", deep: "#1f4f8f" },
  { name: "어스름 늑대", short: "늑대", icon: "🐺", color: "#a9b3c4", deep: "#3c4558" },
  { name: "돌거북", short: "돌거북", icon: "🐢", color: "#9fd27a", deep: "#2f5a1d" },
  { name: "심술 두꺼비", short: "두꺼비", icon: "🐸", color: "#5fd3b0", deep: "#14594a" },
  { name: "바위게", short: "바위게", icon: "🦀", color: "#ff9a6b", deep: "#8a3414" },
  { name: "공허 유충", short: "공허 유충", icon: "🪲", color: "#c79bff", deep: "#4b2380" },
  { name: "드래곤", short: "드래곤", icon: "🐉", color: "#ff6b7d", deep: "#851c2c" },
  { name: "내셔 남작", short: "바론", icon: "👑", color: "#ffd166", deep: "#7a5506" },
];
export const JUNGLE_KINDS = JUNGLE_MONSTERS.length;
export const isMonster = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < JUNGLE_KINDS;
export const monsterName = (k: number) => JUNGLE_MONSTERS[k]?.short ?? "?";

export type JunglePhase = "give" | "respond";

export type JunglePlayerView = {
  userId: number;
  handCount: number;
  pile: number[]; // 몬스터별로 앞에 펼친 장수
  gone: boolean;
};

export type JungleFlightView = {
  origin: number; // 처음 건넨 사람
  from: number; // 지금 건넨 사람
  to: number; // 지금 받은 사람
  claim: number; // 건넨 사람이 말한 몬스터
  chain: number[]; // 지금까지 카드를 거친 사람 (origin → … → from)
  peeked: boolean; // 받은 사람이 몰래 봤다 (그러면 꼭 넘겨야 한다)
  card: number | null; // 내가 본 카드면 진짜 몬스터, 아니면 null
  canPass: boolean; // 받은 사람이 넘길 수 있는 사람이 남아 있다
};

export type JungleReveal = {
  seq: number;
  from: number;
  to: number;
  claim: number;
  card: number;
  saidTrue: boolean; // 받은 사람이 "진짜다"라고 했나
  loser: number; // 카드를 펼친 사람
  timeout: boolean;
};

export type JungleView = {
  order: number[];
  players: JunglePlayerView[];
  phase: JunglePhase;
  turnUserId: number | null; // 지금 뭔가 해야 하는 사람 (건넬 사람 또는 받은 사람)
  giver: number; // 이번 판 카드를 건넬 사람
  flight: JungleFlightView | null;
  myHand: number[] | null; // 몬스터별 내 손패 장수 (참가자만)
  reveal: JungleReveal | null;
  over: boolean;
  loser: number | null;
  loseReason: "pile" | "empty" | null;
};
