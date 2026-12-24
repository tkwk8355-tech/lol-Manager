// =============================================================
// 보드게임 · 비법 도둑: 서버 · 화면이 함께 쓰는 상수 · 타입 (진행은 lib/mysteryEngine.ts)
// - 밤의 야시장에서 또간집 비법 소스가 사라졌다. 누가(인물) · 무엇으로(도구) · 어디에(장소) 숨겼는지 먼저 밝히면 승리.
// - 카드 20장(인물 6 · 도구 6 · 장소 8) 중 종류마다 1장씩 3장을 정답으로 숨기고, 남은 17장을 똑같이 나눈다.
//   나누어떨어지지 않는 카드는 모두에게 공개한다. 2명일 때는 차례가 없는 '야시장 관리인'까지 셋이 나눈다.
// - 내 차례: 발걸음(1~3) → 그 거리 안의 다른 장소로 이동 → 그 장소에서 인물 + 도구를 골라 추리
//   → 다음 사람부터 차례로 반박(맞는 카드가 있는 첫 사람이 한 장을 추리한 사람에게만 보여 준다) → 차례 마치기 또는 최종 고발
// - 최종 고발이 맞으면 승리, 틀리면 내 차례는 없어지고 반박만 계속한다. 실패하지 않은 사람이 1명 남으면 그 사람이 승리.
// - 참가자는 탐정이다. 인물 카드와 참가자는 아무 상관이 없다.
// =============================================================

export const MYSTERY_MIN_PLAYERS = 2;
export const MYSTERY_MAX_PLAYERS = 5;
export const MYSTERY_TURN_MS = 90_000; // 한 차례
export const MYSTERY_SHOW_MS = 30_000; // 반박 카드 고르기
export const MYSTERY_AFTER_MS = 20_000; // 반박이 끝난 뒤 생각할 시간은 최소 이만큼 준다
export const MYSTERY_MAX_STEPS = 3; // 발걸음은 1 ~ 3

/** 2명일 때 끼는 가상의 참가자 (진짜 회원 번호는 양수라 겹치지 않는다) */
export const CARETAKER_ID = -1;
export const CARETAKER_NAME = "야시장 관리인";

export type MysteryKind = "person" | "tool" | "place";
export type MysteryCardInfo = { name: string; kind: MysteryKind; desc: string };

/** 카드 20장 (번호 = 배열 순서): 0~5 인물, 6~11 도구, 12~19 장소 */
export const MYSTERY_CARDS: MysteryCardInfo[] = [
  { name: "달래", kind: "person", desc: "떡볶이 장인" },
  { name: "무쇠", kind: "person", desc: "고물상" },
  { name: "구름", kind: "person", desc: "솜사탕 장수" },
  { name: "별밤", kind: "person", desc: "점술가" },
  { name: "한치", kind: "person", desc: "낚시꾼" },
  { name: "모모", kind: "person", desc: "마술사" },
  { name: "가짜 열쇠", kind: "tool", desc: "도구" },
  { name: "연막탄", kind: "tool", desc: "도구" },
  { name: "긴 낚싯줄", kind: "tool", desc: "도구" },
  { name: "수면 사탕", kind: "tool", desc: "도구" },
  { name: "변장 가면", kind: "tool", desc: "도구" },
  { name: "장난감 드론", kind: "tool", desc: "도구" },
  { name: "꼬치 골목", kind: "place", desc: "장소" },
  { name: "등불 다리", kind: "place", desc: "장소" },
  { name: "점술 천막", kind: "place", desc: "장소" },
  { name: "고물 창고", kind: "place", desc: "장소" },
  { name: "솜사탕 수레", kind: "place", desc: "장소" },
  { name: "낚시 연못", kind: "place", desc: "장소" },
  { name: "마술 무대", kind: "place", desc: "장소" },
  { name: "옥상 포차", kind: "place", desc: "장소" },
];
const idsOf = (kind: MysteryKind) => MYSTERY_CARDS.map((_, i) => i).filter(i => MYSTERY_CARDS[i].kind === kind);
export const PEOPLE = idsOf("person");
export const TOOLS = idsOf("tool");
export const PLACES = idsOf("place");
export const KIND_LABEL: Record<MysteryKind, string> = { person: "인물", tool: "도구", place: "장소" };

export const cardName = (id: number) => MYSTERY_CARDS[id]?.name ?? "?";
export const isCard = (v: unknown, kind?: MysteryKind): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < MYSTERY_CARDS.length && (!kind || MYSTERY_CARDS[v].kind === kind);

/** 모두 여기서 출발한다 (등불 다리) */
export const START_PLACE = 13;

/** 야시장 골목 (장소 카드 번호끼리 잇는다). 장소마다 이웃 2~3곳, 가장 먼 두 곳은 네 걸음 */
export const ALLEYS: [number, number][] = [
  [12, 16], // 꼬치 골목 - 솜사탕 수레
  [12, 17], // 꼬치 골목 - 낚시 연못
  [16, 14], // 솜사탕 수레 - 점술 천막
  [16, 13], // 솜사탕 수레 - 등불 다리
  [14, 19], // 점술 천막 - 옥상 포차
  [14, 18], // 점술 천막 - 마술 무대
  [19, 18], // 옥상 포차 - 마술 무대
  [18, 13], // 마술 무대 - 등불 다리
  [13, 15], // 등불 다리 - 고물 창고
  [15, 17], // 고물 창고 - 낚시 연못
];
export const neighborsOf = (place: number) => ALLEYS.flatMap(([a, b]) => (a === place ? [b] : b === place ? [a] : []));

/** place 에서 다른 장소까지 몇 걸음인지 (자기 자신은 0) */
export const distancesFrom = (place: number): Map<number, number> => {
  const dist = new Map([[place, 0]]);
  const queue = [place];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of neighborsOf(cur)) if (!dist.has(n)) { dist.set(n, dist.get(cur)! + 1); queue.push(n); }
  }
  return dist;
};
/** steps 걸음 안에 갈 수 있는 다른 장소들 (제자리는 안 된다) */
export const reachable = (place: number, steps: number) =>
  [...distancesFrom(place)].filter(([, d]) => d >= 1 && d <= steps).map(([p]) => p);

/** 사람 수 → 나눠 받는 자리 수(2명이면 관리인까지 3) */
export const seatsFor = (players: number) => (players === 2 ? 3 : players);

// ------------------------------------------------------------ 화면에 보내는 값

/** move 이동할 차례 · guess 추리할 차례 · show 누군가 반박 카드를 고르는 중 · after 차례 마치기 / 최종 고발 */
export type MysteryPhase = "move" | "guess" | "show" | "after";

export type MysteryPlayerView = {
  userId: number;
  name: string; // 나간 뒤에도 누구였는지 보이게
  npc: boolean; // 야시장 관리인
  handCount: number;
  place: number | null;
  failed: boolean; // 최종 고발 실패 (차례 없음, 반박만)
  gone: boolean;
  openCards: number[]; // 나가면서 공개된 카드
};

/** none 맞는 카드 없음 · wait 고르는 중 · shown 보여 줌 · left 고르다가 나감 */
export type MysteryAnswer = { userId: number; result: "none" | "wait" | "shown" | "left" };

export type MysteryLogView =
  | {
    id: number; kind: "guess"; by: number; person: number; tool: number; place: number; answers: MysteryAnswer[];
    auto: boolean; // 시간이 지나 서버가 골라 보여 줌
    card: number | null; // 내가 당사자(추리한 사람 · 보여 준 사람)일 때만 채워진다
  }
  | { id: number; kind: "accuse"; by: number; person: number; tool: number; place: number; ok: boolean }
  | { id: number; kind: "leave"; by: number; cards: number[] };

export type MysterySolution = { person: number; tool: number; place: number };

export type MysteryView = {
  gameKey: string; // 판마다 다른 값 (수첩 메모 저장용)
  order: number[]; // 반박 순서 (관리인 포함)
  players: MysteryPlayerView[];
  phase: MysteryPhase;
  turnUserId: number | null; // 지금 차례인 사람
  actorId: number | null; // 지금 뭔가 해야 하는 사람 (차례인 사람 또는 반박 카드 고르는 사람)
  steps: number; // 이번 발걸음
  publicCards: number[]; // 처음부터 공개된 카드
  myHand: number[] | null; // 참가자만
  myChoices: number[] | null; // 내가 반박할 차례일 때 보여 줄 수 있는 카드
  log: MysteryLogView[];
  over: boolean;
  winner: number | null;
  winReason: "accuse" | "last" | null;
  solution: MysterySolution | null; // 끝난 뒤에만
};

// ------------------------------------------------------------ 추리 수첩

export type NoteMark = "O" | "X";

/** 내 화면에 온 정보만으로 확실한 칸을 채운다. key = `${카드}:${사람}` */
export const autoNotes = (v: MysteryView, myId: number | null): Record<string, NoteMark> => {
  const marks: Record<string, NoteMark> = {};
  const seats = v.players.map(p => p.userId);
  const has = (card: number, owner: number | null) => { for (const id of seats) marks[`${card}:${id}`] = id === owner ? "O" : "X"; };
  for (const e of v.log) {
    if (e.kind !== "guess") continue;
    for (const a of e.answers) if (a.result === "none") for (const c of [e.person, e.tool, e.place]) marks[`${c}:${a.userId}`] = "X";
  }
  if (v.myHand && myId !== null) MYSTERY_CARDS.forEach((_, c) => { marks[`${c}:${myId}`] = "X"; });
  for (const e of v.log) {
    if (e.kind !== "guess" || e.card === null) continue;
    const shower = e.answers.find(a => a.result === "shown");
    if (shower) has(e.card, shower.userId);
  }
  for (const c of v.publicCards) has(c, null);
  for (const p of v.players) {
    if (p.gone) MYSTERY_CARDS.forEach((_, c) => { marks[`${c}:${p.userId}`] = "X"; }); // 나간 사람 카드는 전부 공개됐다
    for (const c of p.openCards) has(c, p.userId);
  }
  if (v.myHand && myId !== null) for (const c of v.myHand) has(c, myId);
  return marks;
};
