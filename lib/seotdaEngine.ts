// =============================================================
// 섯다 (두 장 섯다 · 컴퓨터 1~3명) 규칙 엔진 — 화면 없이 상태만 다룬다.
// - 1~10월 화투 20장. 판돈(기본금)을 내고 한 장 → 베팅 → 한 장 더 → 베팅 → 패 공개.
// - 베팅: 다이 · 체크 · 콜 · 삥(기본금만큼) · 하프(판돈의 반 더) · 따당(앞 사람 베팅의 2배). 한 바퀴에 올리기는 4번까지.
// - 족보: 38광땡 > 13 · 18광땡 > 장땡 ~ 1땡 > 알리 > 독사 > 구삥 > 장삥 > 장사 > 세륙 > 갑오(9끗) ~ 1끗 > 망통
//   땡잡이(3광+7열끗)는 1~9땡을, 암행어사(4열끗+7열끗)는 13 · 18광땡을 잡는다. 아니면 망통 · 1끗.
//   구사(4+9)는 남은 상대가 알리 이하면, 멍텅구리구사(4열끗+9열끗)는 9땡 이하면 재경기 (판돈은 그대로 다음 판으로).
// - 칩은 연습용 가짜 돈이다 (클랜 포인트와 상관없음).
// =============================================================

import { shuffle } from "./hwatuCards";

/** 섯다에 쓰는 20장: 1~10월에서 두 장씩 (화투 id). 광은 1 · 3 · 8월, 열끗은 2 · 4 · 5 · 6 · 7 · 8 · 9 · 10월 */
export const SEOTDA_DECK = [
  0, 1, // 1월 광 · 띠
  4, 5, // 2월 열끗 · 띠
  8, 9, // 3월 광 · 띠
  12, 13, // 4월 열끗 · 띠
  16, 17, // 5월
  20, 21, // 6월
  24, 25, // 7월 열끗 · 띠
  28, 29, // 8월 광 · 열끗
  32, 33, // 9월 열끗 · 띠
  36, 37, // 10월
];
const GWANG = new Set([0, 8, 28]);
const YEOL = new Set([4, 12, 16, 20, 24, 29, 32, 36]);
const month = (id: number) => Math.floor(id / 4) + 1;

export type HandRank = {
  value: number; // 클수록 셈
  name: string;
  special?: "ttaengjabi" | "amhaeng" | "gusa" | "meonggusa";
};

export const rankHand = (a: number, b: number): HandRank => {
  const [x, y] = [month(a), month(b)].sort((p, q) => p - q);
  const both = (s: Set<number>) => s.has(a) && s.has(b);
  const has = (id: number) => a === id || b === id;
  if (both(GWANG)) {
    if (has(8) && has(28)) return { value: 1000, name: "38광땡" };
    return { value: 900, name: x === 1 && y === 8 ? "18광땡" : "13광땡" };
  }
  if (x === y) return { value: 800 + x, name: x === 10 ? "장땡" : `${x}땡` };
  if (has(8) && has(24)) return { value: 100, name: "땡잡이", special: "ttaengjabi" }; // 3광 + 7열끗
  if (has(12) && has(24)) return { value: 101, name: "암행어사", special: "amhaeng" }; // 4열끗 + 7열끗
  if (has(12) && has(32)) return { value: 103, name: "멍텅구리구사", special: "meonggusa" };
  if (x === 4 && y === 9) return { value: 103, name: "구사", special: "gusa" };
  const pair = `${x}-${y}`;
  const named: { [k: string]: [number, string] } = {
    "1-2": [700, "알리"], "1-4": [690, "독사"], "1-9": [680, "구삥"],
    "1-10": [670, "장삥"], "4-10": [660, "장사"], "4-6": [650, "세륙"],
  };
  if (named[pair]) return { value: named[pair][0], name: named[pair][1] };
  const kkeut = (x + y) % 10;
  return { value: 100 + kkeut, name: kkeut === 0 ? "망통" : kkeut === 9 ? "갑오" : `${kkeut}끗` };
};

/** 한 장만 봤을 때의 대략적인 세기 (첫 베팅용, 0~1) */
export const oneCardStrength = (id: number) => {
  const m = month(id);
  if (GWANG.has(id)) return 0.62;
  if (m === 10 || m === 1) return 0.55;
  if (m === 4 || m === 9) return 0.48;
  return 0.3 + m * 0.02;
};

/** 두 장 세기 (컴퓨터 판단용, 0~1) */
export const handStrength = (r: HandRank) => {
  if (r.value >= 1000) return 1;
  if (r.value >= 900) return 0.98;
  if (r.value >= 800) return 0.86 + (r.value - 800) * 0.01;
  if (r.value >= 650) return 0.7 + (r.value - 650) * 0.002;
  if (r.special === "ttaengjabi") return 0.45;
  if (r.special === "amhaeng") return 0.4;
  if (r.special === "meonggusa") return 0.55;
  if (r.special === "gusa") return 0.5;
  return 0.1 + (r.value - 100) * 0.06; // 망통 0.1 ~ 갑오 0.64
};

// ---------------------------------------------------------- 상태

export type Act = "die" | "check" | "call" | "pping" | "half" | "ddadang";
export const ACT_LABEL: Record<Act, string> = { die: "다이", check: "체크", call: "콜", pping: "삥", half: "하프", ddadang: "따당" };

export type Seat = {
  name: string;
  chips: number;
  cards: number[];
  bet: number; // 이번 베팅 바퀴에 낸 돈
  total: number; // 이번 판에 낸 돈
  folded: boolean;
  acted: boolean; // 마지막 올리기 이후에 행동했나
  allIn: boolean;
  last: string; // 마지막 행동 (화면 표시)
};

export type SdState = {
  seats: Seat[];
  deck: number[];
  pot: number;
  ante: number;
  round: 1 | 2; // 1 = 한 장 보고 베팅, 2 = 두 장 보고 베팅
  turn: number; // 지금 행동할 자리
  currentBet: number; // 이번 바퀴에서 맞춰야 할 금액
  lastRaise: number; // 마지막으로 올린 폭 (따당 계산)
  raises: number;
  status: "betting" | "showdown" | "over";
  dealer: number;
  result: SdResult | null;
  log: string[];
};

export type SdResult = {
  winners: number[];
  rematch: boolean; // 구사 · 멍구사 재경기
  ranks: (HandRank | null)[]; // 다이한 자리는 null
  pot: number;
  text: string;
};

const MAX_RAISES = 4;

export const newRound = (names: string[], chips: number[], ante: number, dealer: number, carryPot = 0, onlySeats?: number[]): SdState => {
  const deck = shuffle(SEOTDA_DECK);
  let pot = carryPot;
  const seats: Seat[] = names.map((name, i) => {
    const playing = onlySeats ? onlySeats.includes(i) : chips[i] > 0; // 재경기는 올인한 사람도 그대로 참여
    const pay = playing && !carryPot ? Math.min(ante, chips[i]) : 0;
    pot += pay;
    return {
      name, chips: chips[i] - pay, cards: playing ? [deck.pop()!] : [], bet: 0, total: pay,
      folded: !playing, acted: false, allIn: playing && chips[i] - pay === 0, last: playing ? "" : "관전",
    };
  });
  const s: SdState = {
    seats, deck, pot, ante, round: 1, turn: dealer, currentBet: 0, lastRaise: 0, raises: 0,
    status: "betting", dealer, result: null, log: [],
  };
  s.turn = nextActive(s, dealer, true);
  return maybeEndRound(s);
};

const alive = (s: SdState) => s.seats.map((x, i) => i).filter(i => !s.seats[i].folded);
const canAct = (st: Seat) => !st.folded && !st.allIn;

const nextActive = (s: SdState, from: number, inclusive = false) => {
  const n = s.seats.length;
  for (let k = inclusive ? 0 : 1; k <= n; k++) {
    const i = (from + k) % n;
    if (canAct(s.seats[i])) return i;
  }
  return from;
};

export const toCall = (s: SdState, i: number) => Math.max(0, s.currentBet - s.seats[i].bet);

/** 이 자리가 지금 할 수 있는 행동 */
export const legalActs = (s: SdState, i: number): Act[] => {
  const st = s.seats[i];
  if (s.status !== "betting" || s.turn !== i || !canAct(st)) return [];
  const need = toCall(s, i);
  const acts: Act[] = ["die"];
  acts.push(need === 0 ? "check" : "call");
  if (s.raises < MAX_RAISES && st.chips > need) {
    if (s.currentBet === 0) acts.push("pping");
    acts.push("half");
    if (s.currentBet > 0) acts.push("ddadang");
  }
  return acts;
};

/** 행동별로 이번에 더 내는 돈 */
export const costOf = (s: SdState, i: number, act: Act) => {
  const st = s.seats[i];
  const need = toCall(s, i);
  let add = 0;
  if (act === "call") add = need;
  else if (act === "pping") add = need + s.ante;
  else if (act === "half") add = need + Math.max(s.ante, Math.floor((s.pot + need) / 2 / 100) * 100);
  else if (act === "ddadang") add = need + Math.max(s.ante, s.lastRaise * 2);
  return Math.min(add, st.chips);
};

const clone = (s: SdState): SdState => JSON.parse(JSON.stringify(s));

export const act = (state: SdState, i: number, a: Act): SdState => {
  if (!legalActs(state, i).includes(a)) return state;
  const s = clone(state);
  const st = s.seats[i];
  const pay = costOf(s, i, a);
  const need = toCall(s, i);
  st.chips -= pay; st.bet += pay; st.total += pay; s.pot += pay;
  if (st.chips === 0 && a !== "die" && a !== "check") st.allIn = true;
  st.acted = true;
  st.last = ACT_LABEL[a];
  if (a === "die") { st.folded = true; st.last = "다이"; }
  if (a === "call" && st.allIn && pay < need) st.last = "올인";
  if ((a === "pping" || a === "half" || a === "ddadang") && st.bet > s.currentBet) {
    s.lastRaise = st.bet - s.currentBet;
    s.currentBet = st.bet;
    s.raises += 1;
    s.seats.forEach((o, k) => { if (k !== i && canAct(o)) o.acted = false; }); // 다른 사람은 다시 행동
    if (st.allIn) st.last = "올인";
  }
  s.log.push(`${st.name}: ${st.last}`);
  s.turn = nextActive(s, i);
  return maybeEndRound(s);
};

const maybeEndRound = (s: SdState): SdState => {
  const live = alive(s);
  if (live.length <= 1) return settle(s);
  const actors = s.seats.filter(canAct);
  const done = actors.length === 0
    || actors.every(st => st.acted && st.bet >= s.currentBet)
    || (actors.length === 1 && actors[0].bet >= s.currentBet); // 나머지가 다 올인이면 더 걸 사람이 없다
  if (!done) return s;
  // 베팅 바퀴 끝
  if (s.round === 1) {
    s.round = 2;
    for (const st of s.seats) {
      if (!st.folded) st.cards.push(s.deck.pop()!);
      st.bet = 0; st.acted = false;
      if (!st.folded && !st.allIn) st.last = "";
    }
    s.currentBet = 0; s.lastRaise = 0; s.raises = 0;
    if (s.seats.filter(canAct).length <= 1) return settle(s); // 다 올인이면 바로 공개
    s.turn = nextActive(s, s.dealer, true);
    return s;
  }
  return settle(s);
};

/** 패 공개 · 승자 정하기 */
const settle = (s: SdState): SdState => {
  const live = alive(s);
  // 1장만 받은 상태에서 다 죽고 한 명만 남으면 두 번째 장은 안 받는다
  const ranks: (HandRank | null)[] = s.seats.map(st => (st.folded || st.cards.length < 2 ? null : rankHand(st.cards[0], st.cards[1])));
  s.status = "over";
  if (live.length === 1) {
    const w = live[0];
    s.seats[w].chips += s.pot;
    s.result = { winners: [w], rematch: false, ranks, pot: s.pot, text: `${s.seats[w].name} 승 (나머지 다이)` };
    return s;
  }

  const base = (i: number) => ranks[i]!.value;
  const eff = new Map<number, number>();
  for (const i of live) {
    const r = ranks[i]!;
    const othersMax = Math.max(...live.filter(j => j !== i).map(base));
    let v = r.value;
    if (r.special === "ttaengjabi" && othersMax >= 801 && othersMax <= 809) v = 809.5;
    if (r.special === "amhaeng" && othersMax === 900) v = 950;
    eff.set(i, v);
  }
  // 구사 · 멍구사 재경기
  for (const i of live) {
    const r = ranks[i]!;
    const othersMax = Math.max(...live.filter(j => j !== i).map(j => eff.get(j)!));
    if ((r.special === "gusa" && othersMax <= 700) || (r.special === "meonggusa" && othersMax <= 809.5)) {
      s.result = { winners: [], rematch: true, ranks, pot: s.pot, text: `${s.seats[i].name}의 ${r.name}! 재경기 (판돈은 그대로)` };
      return s;
    }
  }
  const best = Math.max(...live.map(i => eff.get(i)!));
  const winners = live.filter(i => eff.get(i) === best);
  const share = Math.floor(s.pot / winners.length);
  winners.forEach((w, k) => { s.seats[w].chips += share + (k === 0 ? s.pot - share * winners.length : 0); });
  const wr = ranks[winners[0]]!;
  const how = wr.special === "ttaengjabi" || wr.special === "amhaeng" ? `${wr.name}로 잡음` : wr.name;
  s.result = {
    winners, rematch: false, ranks, pot: s.pot,
    text: winners.length > 1 ? `${winners.map(w => s.seats[w].name).join(" · ")} 무승부 (${how}) · 나눠 가짐` : `${s.seats[winners[0]].name} 승 · ${how}`,
  };
  return s;
};

// ---------------------------------------------------------- 컴퓨터

export const aiAct = (s: SdState, i: number): Act => {
  const acts = legalActs(s, i);
  const st = s.seats[i];
  const str = s.round === 1 ? oneCardStrength(st.cards[0]) : handStrength(rankHand(st.cards[0], st.cards[1]));
  const need = toCall(s, i);
  const potOdds = need / Math.max(1, s.pot + need);
  const r = Math.random();
  const bluff = r < 0.08;
  const has = (a: Act) => acts.includes(a);
  const live = s.seats.filter(x => !x.folded).length;
  const adj = str - (live - 2) * 0.04; // 사람이 많으면 조금 몸을 사린다

  if (adj > 0.85 || bluff) {
    if (has("ddadang") && r < 0.5) return "ddadang";
    if (has("half")) return "half";
    if (has("pping")) return "pping";
  }
  if (adj > 0.6) {
    if (need === 0) return has("pping") && r < 0.6 ? "pping" : has("half") && r < 0.75 ? "half" : "check";
    if (has("half") && r < 0.25) return "half";
    return "call";
  }
  if (need === 0) return has("pping") && r < 0.18 ? "pping" : "check";
  if (adj > 0.4 && potOdds < 0.4) return "call";
  if (adj > 0.25 && potOdds < 0.2) return "call";
  return "die";
};
