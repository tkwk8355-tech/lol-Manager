// =============================================================
// 고스톱 (맞고 · 2인) 규칙 엔진 — 화면 없이 상태만 다룬다. 컴퓨터 상대도 여기서 고른다.
// - 화투 48장 + 보너스 2장(쌍피 · 삼피) = 50장. 손패 10장씩, 바닥 8장, 더미 22장. 7점부터 고/스톱.
// - 점수: 광(3광 3 · 비광 낀 3광 2 · 4광 4 · 5광 15), 열끗 5장 1점(+1씩) · 고도리 5,
//         띠 5장 1점(+1씩) · 홍단/청단/초단 각 3, 피 10장 1점(+1씩, 쌍피 2장 · 삼피 3장)
// - 고: 1고 +1, 2고 +2, 3고부터 2배씩. 흔들기 · 폭탄 · 피박 · 광박 · 멍박은 각각 2배.
// - 쪽 · 따닥 · 싹쓸이 · 뻑 먹기 · 폭탄은 상대 피 1장을 가져온다 (자뻑은 2장).
// - 보너스 패: 손에서 내면 바로 먹고 더미에서 한 장 가져와 한 번 더 낸다.
//              더미에서 뒤집히면 뒤집은 사람이 먹고 한 장 더 뒤집는다. 처음 바닥에 깔리면 선이 먹고 더미에서 채운다.
//              단, 이어서 뒤집은 패로 뻑이 나면 그 보너스 패는 뻑 더미에 같이 묶이고, 뻑을 먹는 사람이 가져간다 (ppeokBonus).
// - 뒤집은 패가 바닥의 같은 달 2장과 맞으면 (두 장이 다른 패일 때) 먹을 패를 고른다 (status "flippick").
// - 국진(9월 열끗)은 먹을 때 열끗으로 쓸지 쌍피로 쓸지 고른다 (status "gukjin").
// - 3뻑: 한 사람이 뻑을 3번 내면 그 사람이 7점으로 바로 이긴다 (배수 없음).
// - 총통: 처음 받은 손패에 같은 달 4장이면 CHONGTONG_POINTS 점으로 바로 이기거나 계속 친다 (status "chongtong").
//         둘 다 총통이면 선부터 고른다. 바닥에 같은 달 4장이면 다시 나눈다.
// =============================================================

import { BONUS_IDS, card, isBonus, monthOf, shuffle } from "./hwatuCards";

export type Side = 0 | 1; // 0 = 나, 1 = 컴퓨터
export const GUKJIN = 32; // 국화 열끗

export type PlayerState = {
  hand: number[];
  taken: number[];
  go: number;
  goScore: number; // 마지막으로 고를 부른 점수 (이보다 올라야 다시 고/스톱)
  shake: number; // 흔들기 횟수
  bomb: number; // 폭탄 횟수
  dummy: number; // 폭탄 뒤 남은 '뒤집기만 하는' 턴
  gukjin: "yeol" | "pi" | null; // 국진을 어떻게 쓰나 (안 먹었으면 null)
  ppeokCount?: number; // 이번 판에 낸 뻑 횟수 (3이면 3뻑 승리)
};

export const SAMPPEOK_POINTS = 7;
export const CHONGTONG_POINTS = 10;

export type TurnLog = {
  side: Side;
  played: number[];
  flips: number[]; // 더미에서 뒤집은 패 (보너스 포함, 순서대로)
  flipped: number | null; // 마지막으로 뒤집은 일반 패
  drawn: number | null; // 보너스를 내고 더미에서 손으로 가져온 패
  taken: number[];
  stolen: number[];
  events: string[];
  matched: boolean; // 낸 패가 바닥 패와 맞았나 (소리)
  shaken?: number[]; // 흔들기로 상대에게 보여준 같은 달 3장
};

export type GsResult = {
  winner: Side | null; // null = 나가리
  base: number;
  total: number;
  lines: string[];
};

export type GsState = {
  deck: number[];
  floor: number[];
  p: [PlayerState, PlayerState];
  turn: Side;
  status: "play" | "flippick" | "gukjin" | "gostop" | "chongtong" | "over";
  last: TurnLog | null;
  ppeok: Record<number, Side>;
  /** 뻑 더미에 같이 묶인 보너스 패 (달 → 보너스 id들). 뻑을 먹는 사람이 같이 가져간다 */
  ppeokBonus?: Record<number, number[]>;
  /** status "flippick": 뒤집은 패(flip)로 바닥 matches 중 하나를 고르는 중. steal = 이번 턴에 이미 쌓인 피 뺏기 */
  pending?: { flip: number; matches: number[]; steal: number } | null;
  result: GsResult | null;
  /** status "chongtong": 총통을 고를 사람들 (맨 앞이 지금 고르는 사람 = turn) */
  chongtongQueue?: Side[];
  /** 총통을 다 고르고 나서 처음 낼 사람 (선) */
  chongtongFirst?: Side;
};

export type PlayAction =
  | { type: "card"; card: number; pick?: number; shake?: boolean }
  | { type: "bomb"; month: number }
  | { type: "dummy" };

// ---------------------------------------------------------- 점수

export type ScoreDetail = {
  total: number;
  gwang: number; gwangScore: number;
  yeol: number; yeolScore: number; godori: boolean;
  tti: number; ttiScore: number; hong: boolean; cheong: boolean; cho: boolean;
  pi: number; piScore: number;
};

const GODORI = [4, 12, 29];

/** 이 카드가 몇 장짜리 피인지 (국진을 피로 쓰면 쌍피) */
export const piValue = (id: number, gukjinPi = false) => {
  if (id === GUKJIN && gukjinPi) return 2;
  const k = card(id).kind;
  return k === "pi" ? 1 : k === "ssangpi" ? 2 : k === "sampi" ? 3 : 0;
};
/** 먹은 패에서 이 카드를 어느 칸에 놓나 */
export const groupOf = (id: number, gukjinPi = false): "gwang" | "yeol" | "tti" | "pi" => {
  if (id === GUKJIN && gukjinPi) return "pi";
  const k = card(id).kind;
  return k === "gwang" || k === "yeol" || k === "tti" ? k : "pi";
};

export const scoreOf = (taken: number[], gukjinPi = false): ScoreDetail => {
  const cs = taken.map(card);
  const gw = cs.filter(c => c.kind === "gwang");
  const hasBi = gw.some(c => c.biGwang);
  const g = gw.length;
  const gwangScore = g >= 5 ? 15 : g === 4 ? 4 : g === 3 ? (hasBi ? 2 : 3) : 0;

  const y = taken.filter(id => groupOf(id, gukjinPi) === "yeol").length;
  const godori = GODORI.every(id => taken.includes(id));
  const yeolScore = (y >= 5 ? y - 4 : 0) + (godori ? 5 : 0);

  const ttis = cs.filter(c => c.kind === "tti");
  const t = ttis.length;
  const has3 = (set: "hong" | "cheong" | "cho") => ttis.filter(c => c.tti === set).length === 3;
  const hong = has3("hong"), cheong = has3("cheong"), cho = has3("cho");
  const ttiScore = (t >= 5 ? t - 4 : 0) + (hong ? 3 : 0) + (cheong ? 3 : 0) + (cho ? 3 : 0);

  const pi = taken.reduce((n, id) => n + piValue(id, gukjinPi), 0);
  const piScore = pi >= 10 ? pi - 9 : 0;

  return {
    total: gwangScore + yeolScore + ttiScore + piScore,
    gwang: g, gwangScore, yeol: y, yeolScore, godori, tti: t, ttiScore, hong, cheong, cho, pi, piScore,
  };
};
export const playerScore = (p: PlayerState) => scoreOf(p.taken, p.gukjin === "pi");

export const cardValue = (id: number) => {
  const c = card(id);
  if (c.kind === "gwang") return c.biGwang ? 16 : 20;
  if (c.kind === "yeol") return c.godori ? 14 : 10;
  if (c.kind === "tti") return c.tti ? 9 : 6;
  if (c.kind === "sampi") return 12;
  if (c.kind === "ssangpi") return 8;
  return 4;
};
const bestOf = (ids: number[]) => ids.reduce((a, b) => (cardValue(b) > cardValue(a) ? b : a));

// ---------------------------------------------------------- 시작

/** 같은 달 4장이 있으면 그 달 (없으면 null) */
export const chongtongMonth = (ids: number[]): number | null => {
  const cnt: Record<number, number> = {};
  for (const id of ids) {
    if (isBonus(id)) continue;
    const m = monthOf(id);
    cnt[m] = (cnt[m] ?? 0) + 1;
    if (cnt[m] === 4) return m;
  }
  return null;
};
const fourOfMonth = (ids: number[]) => chongtongMonth(ids) !== null;

const freshPlayer = (hand: number[]): PlayerState => ({
  hand: hand.sort((a, b) => a - b), taken: [], go: 0, goScore: 0, shake: 0, bomb: 0, dummy: 0, gukjin: null, ppeokCount: 0,
});

export const newGame = (first: Side): GsState => {
  for (;;) {
    const d = shuffle([...Array.from({ length: 48 }, (_, i) => i), ...BONUS_IDS]);
    const h0 = d.slice(0, 10), h1 = d.slice(10, 20), floor = d.slice(20, 28), deck = d.slice(28);
    if (fourOfMonth(floor)) continue;
    const s: GsState = {
      deck, floor, p: [freshPlayer(h0), freshPlayer(h1)], turn: first,
      status: "play", last: null, ppeok: {}, ppeokBonus: {}, pending: null, result: null,
    };
    // 바닥에 깔린 보너스 패는 선이 먹고 더미에서 채운다
    for (let i = 0; i < s.floor.length; i++) {
      while (isBonus(s.floor[i]) && s.deck.length) {
        s.p[first].taken.push(s.floor[i]);
        s.floor[i] = s.deck.shift()!;
      }
    }
    if (fourOfMonth(s.floor)) continue;
    // 총통: 선부터 차례로 고른다
    const queue = ([first, other(first)] as Side[]).filter(side => fourOfMonth(s.p[side].hand));
    if (queue.length) {
      s.status = "chongtong";
      s.chongtongQueue = queue;
      s.chongtongFirst = first;
      s.turn = queue[0];
    }
    return s;
  }
};

// ---------------------------------------------------------- 패 내기

export const floorMatches = (s: GsState, id: number) => (isBonus(id) ? [] : s.floor.filter(f => monthOf(f) === monthOf(id)));
const sameMonthInHand = (s: GsState, side: Side, month: number) => s.p[side].hand.filter(h => !isBonus(h) && monthOf(h) === month);

export const cardOptions = (s: GsState, side: Side, id: number) => {
  if (isBonus(id)) return { matches: [], canBomb: false, canShake: false, needPick: false };
  const m = monthOf(id);
  const inHand = sameMonthInHand(s, side, m).length;
  const matches = floorMatches(s, id);
  return {
    matches,
    canBomb: inHand === 3 && matches.length === 1,
    canShake: inHand === 3 && matches.length === 0,
    needPick: matches.length === 2 && cardValue(matches[0]) !== cardValue(matches[1]),
  };
};

const clone = (s: GsState): GsState => JSON.parse(JSON.stringify(s));
const other = (side: Side): Side => (side === 0 ? 1 : 0);

/** 먹은 패로 옮긴다 (바닥에서 빼고, 턴 기록에도 남긴다) */
const takeCards = (s: GsState, log: TurnLog, ids: number[]) => {
  s.p[log.side].taken.push(...ids);
  log.taken.push(...ids);
  s.floor = s.floor.filter(f => !ids.includes(f));
};

/** 이 달의 뻑을 먹는다. 뻑에 묶여 있던 보너스 패도 같이 가져온다. 자뻑이면 피를 1장 더 뺏는다 (돌려주는 값) */
const eatPpeok = (s: GsState, log: TurnLog, month: number): number => {
  const owner = s.ppeok[month];
  if (owner === undefined) return 0;
  const stuck = s.ppeokBonus?.[month] ?? [];
  if (stuck.length) {
    s.p[log.side].taken.push(...stuck);
    log.taken.push(...stuck);
    delete s.ppeokBonus![month];
  }
  delete s.ppeok[month];
  if (owner === log.side) { log.events.push("자뻑"); return 1; }
  log.events.push("뻑 먹기");
  return 0;
};

export const playTurn = (state: GsState, action: PlayAction): GsState => {
  if (state.status !== "play") return state;
  const s = clone(state);
  const side = s.turn;
  const me = s.p[side];
  const log: TurnLog = { side, played: [], flips: [], flipped: null, drawn: null, taken: [], stolen: [], events: [], matched: false };
  let steal = 0;

  // 보너스 패를 손에서 낸 경우: 바로 먹고 더미에서 한 장 가져와 한 번 더 낸다
  if (action.type === "card" && isBonus(action.card)) {
    if (!me.hand.includes(action.card)) return state;
    me.hand = me.hand.filter(h => h !== action.card);
    me.taken.push(action.card);
    log.played = [action.card];
    log.taken = [action.card];
    log.events.push("보너스");
    const d = s.deck.shift();
    if (d !== undefined) { me.hand.push(d); log.drawn = d; }
    s.last = log;
    if (me.hand.length === 0 && me.dummy === 0) return afterTurn(s); // 더 낼 패가 없으면 차례를 넘긴다
    return s; // 같은 사람이 이어서 낸다
  }

  s.ppeokBonus ??= {};
  const take = (ids: number[]) => takeCards(s, log, ids);
  const clearPpeok = (month: number) => { steal += eatPpeok(s, log, month); };
  /** 더미에서 한 장 뒤집기. 보너스면 따로 모아 두고 한 장 더 (먹을지 뻑에 묶일지는 뒤에서 정한다) */
  const flipBonus: number[] = [];
  const flip = (): number | undefined => {
    for (;;) {
      const f = s.deck.shift();
      if (f === undefined) return undefined;
      log.flips.push(f);
      if (!isBonus(f)) { log.flipped = f; return f; }
      flipBonus.push(f);
      log.events.push("보너스");
    }
  };
  /** 뒤집은 패가 바닥 같은 달 2장(서로 다른 패)과 맞으면 여기에 남겨 두고 사람이 고르게 한다 */
  let needFlipPick = null as number | null; // (as: 클로저 안에서 바꾸므로 TS가 null로 좁히지 않게)
  const resolveFlip = (f: number) => {
    const ms = s.floor.filter(x => monthOf(x) === monthOf(f));
    s.floor.push(f);
    if (ms.length === 1) take([f, ms[0]]);
    else if (ms.length === 2) {
      if (cardValue(ms[0]) === cardValue(ms[1])) take([f, ms[0]]); // 똑같은 패면 고를 필요가 없다
      else needFlipPick = f;
    } else if (ms.length === 3) { take([f, ...ms]); steal += 1; clearPpeok(monthOf(f)); }
  };

  let handCard: number | null = null;
  let handMatches: number[] = [];

  if (action.type === "dummy") {
    if (me.dummy <= 0) return state;
    me.dummy -= 1;
  } else if (action.type === "bomb") {
    const cards = sameMonthInHand(s, side, action.month);
    const fm = s.floor.filter(f => monthOf(f) === action.month);
    if (cards.length !== 3 || fm.length !== 1) return state;
    me.hand = me.hand.filter(h => !cards.includes(h));
    log.played = cards;
    log.matched = true;
    s.floor.push(...cards);
    take([...cards, ...fm]);
    me.bomb += 1; me.dummy += 2; steal += 1;
    log.events.push("폭탄");
    clearPpeok(action.month);
  } else {
    const h = action.card;
    if (!me.hand.includes(h)) return state;
    if (action.shake && cardOptions(s, side, h).canShake) {
      me.shake += 1;
      log.events.push("흔들기");
      log.shaken = sameMonthInHand(s, side, monthOf(h)); // 손에서 빼기 전에 3장을 기록해 상대에게 보여준다
    }
    me.hand = me.hand.filter(x => x !== h);
    log.played = [h];
    handMatches = s.floor.filter(f => monthOf(f) === monthOf(h));
    log.matched = handMatches.length > 0;
    s.floor.push(h);
    handCard = h;
  }

  const f = flip();

  // 뻑이 나면 방금 뒤집힌 보너스 패는 뻑 더미에 같이 묶는다. 아니면 뒤집은 사람이 바로 먹는다
  const ppeokNow = handCard !== null && f !== undefined && monthOf(f) === monthOf(handCard) && handMatches.length === 1;
  if (flipBonus.length) {
    if (ppeokNow) {
      const hm = monthOf(handCard!);
      s.ppeokBonus[hm] = [...(s.ppeokBonus[hm] ?? []), ...flipBonus];
    } else {
      me.taken.push(...flipBonus);
      log.taken.push(...flipBonus);
    }
  }

  if (handCard !== null) {
    const h = handCard;
    const hm = monthOf(h);
    const n = handMatches.length;
    if (f !== undefined && monthOf(f) === hm && n < 3) {
      s.floor.push(f);
      if (n === 0) { take([h, f]); steal += 1; log.events.push("쪽"); }
      else if (n === 1) {
        s.ppeok[hm] = side;
        me.ppeokCount = (me.ppeokCount ?? 0) + 1;
        log.events.push(flipBonus.length ? "뻑 (보너스 패도 묶임)" : "뻑");
        if (me.ppeokCount >= 3) return finishSamPpeok(s, log, side);
      }
      else { take([h, ...handMatches, f]); steal += 1; log.events.push("따닥"); }
    } else {
      if (n === 1) take([h, handMatches[0]]);
      else if (n === 2) {
        const pick = action.type === "card" && action.pick !== undefined && handMatches.includes(action.pick) ? action.pick : bestOf(handMatches);
        take([h, pick]);
      } else if (n === 3) { take([h, ...handMatches]); steal += 1; clearPpeok(hm); }
      if (f !== undefined) resolveFlip(f);
    }
  } else if (f !== undefined) {
    resolveFlip(f);
  }

  if (needFlipPick !== null) {
    const fp: number = needFlipPick;
    s.pending = { flip: fp, matches: s.floor.filter(x => x !== fp && monthOf(x) === monthOf(fp)), steal };
    s.status = "flippick";
    s.last = log;
    return s; // chooseFlip 으로 이어서 마무리
  }
  return endTurn(s, log, steal);
};

/** 뒤집은 패로 바닥 2장 중 하나를 골라 먹고 턴을 마무리한다 */
export const chooseFlip = (state: GsState, pick: number): GsState => {
  if (state.status !== "flippick" || !state.pending || !state.last) return state;
  const s = clone(state);
  const pd = s.pending!;
  const log = s.last!;
  const chosen = pd.matches.includes(pick) ? pick : bestOf(pd.matches);
  takeCards(s, log, [pd.flip, chosen]);
  s.status = "play";
  return endTurn(s, log, pd.steal);
};

/** 싹쓸이 · 피 뺏기 · 국진 확인까지 하고 턴을 넘긴다 */
const endTurn = (s: GsState, log: TurnLog, steal: number): GsState => {
  const me = s.p[log.side], op = s.p[other(log.side)];
  s.pending = null;
  if (s.floor.length === 0 && s.deck.length > 0) { steal += 1; log.events.push("싹쓸이"); }

  // 상대 피 가져오기 (그냥 피부터, 없으면 쌍피 · 삼피. 국진은 안 가져간다)
  for (let i = 0; i < steal; i++) {
    let at = op.taken.findIndex(t => card(t).kind === "pi");
    if (at < 0) at = op.taken.findIndex(t => card(t).kind === "ssangpi");
    if (at < 0) at = op.taken.findIndex(t => card(t).kind === "sampi");
    if (at < 0) break;
    const [pi] = op.taken.splice(at, 1);
    me.taken.push(pi);
    log.stolen.push(pi);
  }

  s.last = log;

  // 국진을 처음 먹었으면 열끗/쌍피를 먼저 고른다
  if (log.taken.includes(GUKJIN) && me.gukjin === null) {
    s.status = "gukjin";
    return s;
  }
  return afterTurn(s);
};

/** 턴을 마무리: 7점 이상이면 고/스톱, 아니면 다음 사람 */
const afterTurn = (s: GsState): GsState => {
  const me = s.p[s.turn];
  const sc = playerScore(me).total;
  if (sc >= 7 && sc > me.goScore) {
    const lastTurn = s.deck.length === 0 || (me.hand.length === 0 && me.dummy === 0);
    if (lastTurn) return finish(s, s.turn);
    s.status = "gostop";
    return s;
  }
  s.status = "play";
  return nextTurn(s);
};

export const chooseGukjin = (state: GsState, asPi: boolean): GsState => {
  if (state.status !== "gukjin") return state;
  const s = clone(state);
  s.p[s.turn].gukjin = asPi ? "pi" : "yeol";
  s.last?.events.push(asPi ? "국진 쌍피" : "국진 열끗");
  return afterTurn(s);
};

const nextTurn = (s: GsState): GsState => {
  const left = (p: PlayerState) => p.hand.length + p.dummy;
  if (s.deck.length === 0 || (left(s.p[0]) === 0 && left(s.p[1]) === 0)) {
    s.status = "over";
    s.result = { winner: null, base: 0, total: 0, lines: ["둘 다 7점을 못 내서 나가리예요."] };
    return s;
  }
  const nxt = other(s.turn);
  if (left(s.p[nxt]) > 0) s.turn = nxt; // 상대가 낼 패가 없으면 그대로 내 차례
  return s;
};

export const declare = (state: GsState, go: boolean): GsState => {
  if (state.status !== "gostop") return state;
  const s = clone(state);
  const me = s.p[s.turn];
  if (!go) return finish(s, s.turn);
  me.go += 1;
  me.goScore = playerScore(me).total;
  s.status = "play";
  if (s.last) s.last.events.push(`${me.go}고`);
  return nextTurn(s);
};

/** side 가 지금 스톱하면 몇 점인가 (고 · 흔들기 · 폭탄 · 박 배수 포함). 상태는 바꾸지 않는다 */
export const stopResult = (s: GsState, side: Side): { base: number; total: number; lines: string[] } => {
  const me = s.p[side], op = s.p[other(side)];
  const sc = playerScore(me), os = playerScore(op);
  const lines: string[] = [];
  if (sc.gwangScore) lines.push(`광 ${sc.gwang}장 ${sc.gwangScore}점`);
  if (sc.godori) lines.push("고도리 5점");
  if (sc.yeol >= 5) lines.push(`열끗 ${sc.yeol}장 ${sc.yeol - 4}점`);
  if (sc.hong) lines.push("홍단 3점");
  if (sc.cheong) lines.push("청단 3점");
  if (sc.cho) lines.push("초단 3점");
  if (sc.tti >= 5) lines.push(`띠 ${sc.tti}장 ${sc.tti - 4}점`);
  if (sc.piScore) lines.push(`피 ${sc.pi}장 ${sc.piScore}점`);

  let pts = sc.total;
  if (me.go > 0) {
    pts += me.go;
    lines.push(`${me.go}고 +${me.go}`);
    if (me.go >= 3) { pts *= 2 ** (me.go - 2); lines.push(`${me.go}고 ×${2 ** (me.go - 2)}`); }
  }
  let mult = 1;
  const x2 = (label: string) => { mult *= 2; lines.push(`${label} ×2`); };
  for (let i = 0; i < me.shake; i++) x2("흔들기");
  for (let i = 0; i < me.bomb; i++) x2("폭탄");
  if (sc.piScore > 0 && os.pi > 0 && os.pi < 8) x2("피박");
  if (sc.gwangScore > 0 && os.gwang === 0) x2("광박");
  if (sc.yeol >= 7) x2("멍박");
  if (op.go > 0) lines.push("상대 고박");
  return { base: sc.total, total: pts * mult, lines };
};

const finish = (s: GsState, side: Side): GsState => {
  const r = stopResult(s, side);
  s.status = "over";
  s.turn = side;
  s.result = { winner: side, ...r };
  return s;
};

/** 총통: win 이면 CHONGTONG_POINTS 점으로 바로 이기고, 아니면 다음 총통 사람 · 없으면 선부터 친다 */
export const declareChongtong = (state: GsState, win: boolean): GsState => {
  if (state.status !== "chongtong") return state;
  const s = clone(state);
  const side = s.turn;
  const m = chongtongMonth(s.p[side].hand);
  if (win && m !== null) {
    s.status = "over";
    s.chongtongQueue = [];
    s.result = { winner: side, base: CHONGTONG_POINTS, total: CHONGTONG_POINTS, lines: [`총통 (${m}월 4장) ${CHONGTONG_POINTS}점`] };
    return s;
  }
  const rest = (s.chongtongQueue ?? []).filter(x => x !== side);
  s.chongtongQueue = rest;
  if (rest.length) { s.turn = rest[0]; return s; }
  s.status = "play";
  s.turn = s.chongtongFirst ?? side;
  return s;
};

/** 3뻑: 뻑을 3번 낸 사람이 7점으로 바로 이긴다 (고 · 흔들기 · 박 등 배수 없음) */
const finishSamPpeok = (s: GsState, log: TurnLog, side: Side): GsState => {
  log.events.push("3뻑");
  s.last = log;
  s.pending = null;
  s.status = "over";
  s.turn = side;
  s.result = { winner: side, base: SAMPPEOK_POINTS, total: SAMPPEOK_POINTS, lines: [`3뻑 ${SAMPPEOK_POINTS}점`] };
  return s;
};

// ---------------------------------------------------------- 컴퓨터

/** 컴퓨터의 총통: 바로 이긴다 */
export const aiChongtong = (s: GsState): boolean => s.status === "chongtong";

export const aiAction = (s: GsState): PlayAction => {
  const side = s.turn;
  const me = s.p[side];
  if (me.hand.length === 0) return { type: "dummy" };
  const bonus = me.hand.find(isBonus);
  if (bonus !== undefined) return { type: "card", card: bonus };

  const gk = me.gukjin === "pi";
  const base = scoreOf(me.taken, gk).total;
  let best: { a: PlayAction; v: number } | null = null;
  const consider = (a: PlayAction, v: number) => { if (!best || v > best.v) best = { a, v }; };

  for (const h of me.hand) {
    const o = cardOptions(s, side, h);
    if (o.canBomb) {
      const got = [...sameMonthInHand(s, side, monthOf(h)), ...o.matches];
      consider({ type: "bomb", month: monthOf(h) }, got.reduce((n, id) => n + cardValue(id), 0) + 30);
      continue;
    }
    let got: number[] = [];
    if (o.matches.length === 1) got = [h, o.matches[0]];
    else if (o.matches.length === 2) got = [h, bestOf(o.matches)];
    else if (o.matches.length === 3) got = [h, ...o.matches];
    const gain = scoreOf([...me.taken, ...got], gk).total - base;
    let v = got.reduce((n, id) => n + cardValue(id), 0) + gain * 15 + (o.matches.length === 3 ? 10 : 0);
    if (got.length === 0) v = -cardValue(h) + (o.canShake ? 3 : 0);
    consider({ type: "card", card: h, shake: o.canShake }, v + Math.random());
  }
  const pick = best as { a: PlayAction; v: number } | null;
  if (me.dummy > 0 && (!pick || pick.v < 0)) return { type: "dummy" };
  return pick ? pick.a : { type: "card", card: me.hand[0] };
};

/** 컴퓨터가 뒤집은 패로 먹을 패: 더 좋은 패 */
export const aiFlipPick = (s: GsState): number => (s.pending ? bestOf(s.pending.matches) : -1);

/** 컴퓨터의 국진: 열끗이 이미 4장 이상이면 열끗, 아니면 쌍피 */
export const aiGukjin = (s: GsState): boolean => {
  const me = s.p[s.turn];
  const yeolOthers = me.taken.filter(id => id !== GUKJIN && card(id).kind === "yeol").length;
  return yeolOthers < 4;
};

export const aiGo = (s: GsState): boolean => {
  const me = s.p[s.turn], op = s.p[other(s.turn)];
  const opScore = playerScore(op).total;
  const left = me.hand.length + me.dummy;
  if (left < 2) return false;
  if (opScore >= 4) return false;
  if (me.go >= 2) return Math.random() < 0.35;
  return opScore <= 2 ? true : Math.random() < 0.55;
};
