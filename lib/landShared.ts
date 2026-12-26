// =============================================================
// 보드게임 · 지구 한 바퀴 — 서버 · 화면이 함께 쓰는 판 · 가격 · 타입 (진행은 lib/landEngine.ts)
// 규칙
// - 2~4명. 36칸을 돌며 나라를 사고, 건물을 올리고, 남이 오면 통행료를 받는다. 돈 단위는 '만'.
// - 내 차례: 주사위를 1개 굴릴지 2개 굴릴지 고른다. 2개가 같은 눈이면 한 번 더 (한 차례에 한 번만).
// - 빈 나라: 살 수 있고, 산 자리에서 바로 카페를 지을 수 있다. 내 나라: 건물을 한 단계 올린다 (카페 → 리조트 → 전망탑).
// - 남의 나라: 통행료를 낸다. 전망탑이 없으면 투자한 돈의 2배로 사들일 수도 있다.
// - 한 대륙(4개국)에서 3곳을 가지면 통행료 1.5배, 4곳이면 2배.
// - 우리 집: 지나거나 도착하면 용돈. 딱 도착하면 내 나라 아무 곳이나 한 단계 지을 수 있다.
// - 환승 공항: 요금을 내고 1~6칸 앞을 골라 간다. 태풍: 다음 차례는 주사위 1개. 세관: 가진 현금의 10%.
//   여행 적금: 10만을 맡기면 다음에 우리 집을 지날 때 25만으로 돌려받는다 (한 번에 하나만).
// - 자유 항공권: 요금을 내고 판 위 아무 칸으로나 간다. 외딴섬: 최대 2번 쉰다. 구조 요금을 내거나 주사위 2개가 같은 눈이면 바로 나온다.
// - 돈이 모자라면 나라를 팔아 갚고, 다 팔아도 모자라면 파산. 혼자 남거나 20라운드가 끝나면 재산이 많은 사람이 승리.
// - 이름 · 칸 순서 · 가격 · 엽서 문구 · 말은 이 사이트에서 새로 만든 것이다.
// =============================================================

export const LAND_MIN_PLAYERS = 2;
export const LAND_MAX_PLAYERS = 4;
export const LAND_ROUNDS = 20;
export const START_CASH = 220;
/** 늦게 시작하는 자리일수록 더 받는 돈 (먼저 시작하면 좋은 땅을 먼저 사서 유리하다) */
export const LATE_BONUS = 15;
export const SALARY = 25;
export const AIRPORT_FEE = 8;
export const AIRPORT_MAX_STEPS = 6;
export const DEPOSIT = 10;
export const DEPOSIT_BACK = 25;
export const TRAVEL_FEE = 15;
export const RESCUE_FEE = 15;
export const ISLAND_TURNS = 2;
export const CUSTOMS_RATE = 0.1;
export const SELL_RATE = 0.7;
export const TAKEOVER_RATE = 2;

/** 주사위 굴리기 · 고르기 · 돈 마련하기 제한 시간 (말이 움직이는 시간은 따로 더한다) */
export const LAND_ROLL_MS = 40_000;
export const LAND_PICK_MS = 30_000;
export const LAND_DEBT_MS = 60_000;

export type Continent = "oceania" | "africa" | "asia" | "south" | "north" | "europe";
export const CONTINENTS: Record<Continent, { name: string; color: string }> = {
  oceania: { name: "오세아니아", color: "#12a5a0" },
  africa: { name: "아프리카", color: "#d9822b" },
  asia: { name: "아시아", color: "#d6457a" },
  south: { name: "남아메리카", color: "#5b9a2f" },
  north: { name: "북아메리카", color: "#1d93c4" },
  europe: { name: "유럽", color: "#5a63d6" },
};

export type CountryCell = { kind: "country"; name: string; flag: string; continent: Continent; price: number };
export type SpecialKind = "home" | "postcard" | "airport" | "storm" | "customs" | "bank" | "island" | "travel";
export type LandCell = CountryCell | { kind: SpecialKind; name: string };

const c = (name: string, flag: string, continent: Continent, price: number): CountryCell => ({ kind: "country", name, flag, continent, price });

/** 칸 순서 = 말이 가는 길. 0 · 9 · 18 · 27 이 네 모서리이고, 3칸마다 특별한 칸이라 판이 대칭이다. flag 는 public/boardgame/flags/<flag>.svg */
export const LAND_CELLS: LandCell[] = [
  { kind: "home", name: "우리 집" },
  c("팔라우", "pw", "oceania", 12),
  c("피지", "fj", "oceania", 14),
  { kind: "postcard", name: "엽서" },
  c("뉴질랜드", "nz", "oceania", 20),
  c("호주", "au", "oceania", 24),
  { kind: "bank", name: "여행 적금" },
  c("케냐", "ke", "africa", 16),
  c("모로코", "ma", "africa", 20),
  { kind: "travel", name: "자유 항공권" },
  c("이집트", "eg", "africa", 24),
  c("남아공", "za", "africa", 26),
  { kind: "postcard", name: "엽서" },
  c("페루", "pe", "south", 20),
  c("칠레", "cl", "south", 22),
  { kind: "airport", name: "환승 공항" },
  c("콜롬비아", "co", "south", 24),
  c("브라질", "br", "south", 30),
  { kind: "island", name: "외딴섬" },
  c("베트남", "vn", "asia", 22),
  c("태국", "th", "asia", 24),
  { kind: "postcard", name: "엽서" },
  c("일본", "jp", "asia", 32),
  c("대한민국", "kr", "asia", 40),
  { kind: "customs", name: "세관" },
  c("자메이카", "jm", "north", 24),
  c("멕시코", "mx", "north", 26),
  { kind: "storm", name: "태풍" },
  c("캐나다", "ca", "north", 32),
  c("미국", "us", "north", 38),
  { kind: "postcard", name: "엽서" },
  c("스페인", "es", "europe", 28),
  c("이탈리아", "it", "europe", 32),
  { kind: "airport", name: "환승 공항" },
  c("프랑스", "fr", "europe", 36),
  c("영국", "gb", "europe", 38),
];
export const CELL_COUNT = LAND_CELLS.length;

export const LEVELS = ["땅", "카페", "리조트", "전망탑"] as const;
export const MAX_LEVEL = LEVELS.length - 1;
/** 단계마다 드는 돈 · 받는 통행료 (땅값의 배수) */
const BUILD_RATE = [1, 0.6, 0.9, 1.2];
const TOLL_RATE = [0.5, 1.4, 2.8, 4.8];

export const countryAt = (cell: number): CountryCell | null => {
  const x = LAND_CELLS[cell];
  return x?.kind === "country" ? x : null;
};
export const continentCells = (k: Continent): number[] => LAND_CELLS.flatMap((x, i) => (x.kind === "country" && x.continent === k ? [i] : []));

/** level 단계로 올리는 데 드는 돈 (0 = 땅 사기) */
export const costOf = (cell: number, level: number) => Math.round((countryAt(cell)?.price ?? 0) * BUILD_RATE[level]);
/** 지금까지 들어간 돈 */
export const investedOf = (cell: number, level: number) => {
  let sum = 0;
  for (let i = 0; i <= level; i++) sum += costOf(cell, i);
  return sum;
};
export const sellPriceOf = (cell: number, level: number) => Math.floor(investedOf(cell, level) * SELL_RATE);
export const takeoverPriceOf = (cell: number, level: number) => investedOf(cell, level) * TAKEOVER_RATE;

export type Land = { owner: number; level: number };
export type Lands = Record<number, Land>;

export const continentBonus = (lands: Lands, owner: number, k: Continent) => {
  const n = continentCells(k).filter(i => lands[i]?.owner === owner).length;
  return n >= 4 ? 2 : n >= 3 ? 1.5 : 1;
};
export const tollOf = (lands: Lands, cell: number) => {
  const land = lands[cell], country = countryAt(cell);
  return land && country ? Math.round(country.price * TOLL_RATE[land.level] * continentBonus(lands, land.owner, country.continent)) : 0;
};
/** 주인이 바뀌기 전에 보여 줄 기본 통행료 (대륙 보너스 없음) */
export const baseTollOf = (cell: number, level: number) => Math.round((countryAt(cell)?.price ?? 0) * TOLL_RATE[level]);
export const cellsOf = (lands: Lands, owner: number) => Object.keys(lands).map(Number).filter(i => lands[i].owner === owner);
export const worthOf = (lands: Lands, owner: number, cash: number) => cash + cellsOf(lands, owner).reduce((a, i) => a + investedOf(i, lands[i].level), 0);
export const canBuildAt = (lands: Lands, owner: number, cash: number, cell: number) => {
  const l = lands[cell];
  return !!l && l.owner === owner && l.level < MAX_LEVEL && cash >= costOf(cell, l.level + 1);
};

export type Postcard = { title: string; text: string };
/** 엽서: 순서가 lib/landEngine.ts 의 POSTCARD_EFFECTS 와 짝이다 */
export const POSTCARDS: Postcard[] = [
  { title: "인생 사진 한 장", text: "노을 사진이 여행 잡지 표지에 실렸어요. 15만을 받아요." },
  { title: "골목 맛집 지도", text: "직접 그린 맛집 지도가 불티나게 팔렸어요. 20만을 받아요." },
  { title: "가방이 너무 무거워", text: "돌멩이 기념품을 잔뜩 넣었더니 짐값이 나왔어요. 10만을 내요." },
  { title: "갈매기의 습격", text: "갈매기가 휴대폰을 물고 날아갔어요. 12만을 내요." },
  { title: "등 뒤에서 부는 바람", text: "순풍을 탔어요. 앞으로 3칸 가요." },
  { title: "모자를 두고 왔다", text: "아까 그 벤치에 모자가 있어요. 뒤로 2칸 가요." },
  { title: "창문을 안 닫았나?", text: "불안해서 못 참겠어요. 우리 집까지 바로 가요." },
  { title: "택시비 나눠 내기", text: "내가 먼저 낸 택시비를 돌려받아요. 모두에게 5만씩 받아요." },
  { title: "오늘은 내가 쏜다", text: "길거리 간식을 한턱냈어요. 모두에게 4만씩 줘요." },
  { title: "현지인 친구", text: "다음에 내는 통행료가 반값이에요." },
  { title: "솜씨 좋은 목수", text: "내 나라 중 가장 싼 곳을 공짜로 한 단계 올려요." },
  { title: "비 새는 지붕", text: "내 건물 한 단계마다 수리비 3만을 내요." },
  { title: "발길 닿는 대로", text: "앞에 있는 가장 가까운 빈 나라로 가요." },
  { title: "먹구름 예보", text: "다음 차례에는 주사위를 1개만 굴려요." },
];

/** 말이 한 번 움직이는 데 걸리는 시간 (화면 애니메이션 · 서버 제한 시간 여유가 같이 쓴다) */
export const stepMs = (steps: number) => (steps > 12 ? 90 : 190);
export const DICE_MS = 1300;
/** 엽서를 읽을 틈 */
export const CARD_MS = 1500;

/**
 * roll 굴리기 · buy 빈 나라 사기 · build 내 나라 짓기 · takeover 사들이기 · home 원하는 곳 짓기 · airport 환승 · travel 자유 항공권 · bank 적금 들기 · debt 돈 마련하기
 */
export type LandPhase = "roll" | "buy" | "build" | "takeover" | "home" | "airport" | "travel" | "bank" | "debt";
export type LandMove = { id: number; userId: number; path: number[] };
export type LandRoll = { id: number; userId: number; dice: number[] };
export type LandDebt = { amount: number; to: number[]; reason: string };

export type LandPlayerView = {
  userId: number; name: string; piece: number; cash: number; worth: number; pos: number;
  oneDie: boolean; coupon: boolean; saving: boolean; stuck: number; out: "bankrupt" | "left" | null;
};
export type LandView = {
  gameKey: string;
  order: number[];
  players: LandPlayerView[];
  lands: Lands;
  phase: LandPhase;
  turnUserId: number | null;
  again: boolean; // 같은 눈이라 이번 이동 뒤에 한 번 더 굴린다
  round: number;
  roll: LandRoll | null;
  card: { id: number; userId: number; index: number } | null;
  debt: LandDebt | null;
  moves: LandMove[]; // 최근 이동 (화면에서 한 칸씩 움직이는 용도)
  over: boolean;
  winners: number[];
  endBy: "last" | "rounds" | null;
};

const hasBatchim = (w: string) => { const n = w.charCodeAt(w.length - 1) - 0xac00; return n >= 0 && n < 11172 && n % 28 > 0; };
export const eul = (w: string) => `${w}${hasBatchim(w) ? "을" : "를"}`;
