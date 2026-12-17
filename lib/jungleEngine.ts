// =============================================================
// 보드게임 · 정글 포커 진행 (서버 전용, 방 관리는 lib/boardgameGame.ts) — 규칙은 lib/jungleShared.ts 맨 위
// - 상태는 평범한 객체라서 방이 메모리에 그대로 들고 있는다.
// - 행동마다 turnCount 를 올려서 방이 제한 시간을 다시 재게 한다.
// =============================================================

import { BoardgameError } from "./boardgameShared";
import {
  JUNGLE_COPIES, JUNGLE_KINDS, JUNGLE_LOSE_COUNT, isMonster, monsterName,
  type JunglePhase, type JungleReveal, type JungleView,
} from "./jungleShared";

type Player = { userId: number; hand: number[]; pile: number[]; gone: boolean };

type Flight = { card: number; origin: number; from: number; to: number; claim: number; chain: number[]; peeked: boolean };

export type JungleState = {
  order: number[];
  players: Record<number, Player>;
  phase: JunglePhase;
  giver: number;
  flight: Flight | null;
  turnCount: number;
  over: boolean;
  loser: number | null;
  loseReason: "pile" | "empty" | null;
  reveal: JungleReveal | null;
  revealSeq: number;
  names: (id: number) => string; // 기록 문장에 쓸 닉네임 (방이 넣어 준다)
};

export type JungleResult = { text: string; notes: string[] };

const err = (msg: string, status = 400) => new BoardgameError(msg, status);
const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const pickOne = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const q = (k: number) => `‘${monsterName(k)}’`;

const activeIds = (s: JungleState) => s.order.filter(id => !s.players[id].gone);
export const turnUserOf = (s: JungleState): number | null => (s.over ? null : s.phase === "give" ? s.giver : s.flight?.to ?? null);

/** 지금 받은 사람이 카드를 넘길 수 있는 사람들 (카드를 아직 안 거친 사람) */
const passTargets = (s: JungleState): number[] => {
  const f = s.flight;
  if (!f) return [];
  return activeIds(s).filter(id => id !== f.to && !f.chain.includes(id));
};

// ------------------------------------------------------------ 시작

export const createJungle = (playerIds: number[], names: (id: number) => string): JungleState => {
  const order = shuffle(playerIds);
  const deck = shuffle(Array.from({ length: JUNGLE_KINDS * JUNGLE_COPIES }, (_, i) => i % JUNGLE_KINDS));
  const players: Record<number, Player> = {};
  for (const id of order) players[id] = { userId: id, hand: [], pile: Array(JUNGLE_KINDS).fill(0), gone: false };
  deck.forEach((k, i) => players[order[i % order.length]].hand.push(k));
  return {
    order, players, phase: "give", giver: order[0], flight: null, turnCount: 0,
    over: false, loser: null, loseReason: null, reveal: null, revealSeq: 0, names,
  };
};

// ------------------------------------------------------------ 내부

const finish = (s: JungleState, loser: number, reason: "pile" | "empty") => {
  s.over = true;
  s.loser = loser;
  s.loseReason = reason;
};

/** 다음에 건넬 사람을 정한다. 손패가 없으면 그 사람이 진다 */
const setGiver = (s: JungleState, id: number, notes: string[]) => {
  s.phase = "give";
  s.flight = null;
  s.giver = id;
  if (!s.over && s.players[id].hand.length === 0) {
    finish(s, id, "empty");
    notes.push(`${s.names(id)} 님은 건넬 카드가 없어서 졌어요.`);
  }
};

/** 맞히기 결과 처리: 틀린 쪽이 카드를 펼치고 다음에 건넨다 */
const resolve = (s: JungleState, saidTrue: boolean, timeout: boolean): JungleResult => {
  const f = s.flight!;
  const truth = f.card === f.claim;
  const correct = saidTrue === truth;
  const loser = correct ? f.from : f.to;
  const p = s.players[loser];
  p.pile[f.card]++;
  s.reveal = { seq: ++s.revealSeq, from: f.from, to: f.to, claim: f.claim, card: f.card, saidTrue, loser, timeout };
  s.turnCount++;
  const notes: string[] = [];
  const text = `${timeout ? "⏰ 시간 초과 — " : ""}${saidTrue ? "“진짜다!”" : "“거짓말!”"} → 실제로는 ${q(f.card)} · ${correct ? "맞혔어요" : "틀렸어요"}! ${s.names(loser)} 님이 펼쳐요.`;
  if (p.pile[f.card] >= JUNGLE_LOSE_COUNT) {
    finish(s, loser, "pile");
    notes.push(`${s.names(loser)} 님 앞에 ${monsterName(f.card)} 카드가 ${JUNGLE_LOSE_COUNT}장 모였어요!`);
    s.flight = null;
  } else {
    setGiver(s, loser, notes);
  }
  return { text, notes };
};

const mustTurn = (s: JungleState, userId: number, phase: JunglePhase) => {
  if (s.over) throw err("게임이 끝났어요.", 409);
  if (s.phase !== phase || turnUserOf(s) !== userId) throw err("지금은 내 차례가 아니에요.", 409);
  return s.players[userId];
};

const checkTarget = (s: JungleState, userId: number, to: unknown, allowed: number[]) => {
  const id = Number(to);
  if (id === userId) throw err("나에게는 건넬 수 없어요.");
  if (!allowed.includes(id)) throw err("그 사람에게는 건넬 수 없어요.");
  return id;
};

// ------------------------------------------------------------ 행동

/** 건네기: 손패의 card 를 to 에게, claim 이라고 말하며 */
export const giveCard = (s: JungleState, userId: number, card: unknown, to: unknown, claim: unknown): JungleResult => {
  const p = mustTurn(s, userId, "give");
  if (!isMonster(card) || !p.hand.includes(card)) throw err("건넬 카드를 골라 주세요.");
  if (!isMonster(claim)) throw err("무슨 몬스터라고 말할지 골라 주세요.");
  const target = checkTarget(s, userId, to, activeIds(s));
  p.hand.splice(p.hand.indexOf(card), 1);
  s.flight = { card, origin: userId, from: userId, to: target, claim, chain: [userId], peeked: false };
  s.phase = "respond";
  s.turnCount++;
  return { text: `${s.names(target)} 님에게 카드를 건네며 “이건 ${monsterName(claim)}!”`, notes: [] };
};

/** 받은 사람: 진짜다(true) / 거짓말이다(false) */
export const guessCard = (s: JungleState, userId: number, saidTrue: boolean): JungleResult => {
  mustTurn(s, userId, "respond");
  if (s.flight!.peeked) throw err("카드를 몰래 봤으니 다른 사람에게 넘겨야 해요.", 409);
  return resolve(s, saidTrue, false);
};

/** 받은 사람: 넘기기 전에 몰래 보기 (보고 나면 맞히기는 못 하고 꼭 넘겨야 한다) */
export const peekCard = (s: JungleState, userId: number): JungleResult | null => {
  mustTurn(s, userId, "respond");
  const f = s.flight!;
  if (!passTargets(s).length) throw err("넘길 사람이 없어요. 진짜인지 거짓말인지 맞혀야 해요.", 409);
  f.peeked = true;
  return null;
};

/** 받은 사람: 몰래 본 카드를 아직 안 거친 사람에게 넘기기 */
export const passCard = (s: JungleState, userId: number, to: unknown, claim: unknown): JungleResult => {
  mustTurn(s, userId, "respond");
  const f = s.flight!;
  if (!f.peeked) throw err("넘기려면 먼저 카드를 봐야 해요.", 409);
  if (!isMonster(claim)) throw err("무슨 몬스터라고 말할지 골라 주세요.");
  const target = checkTarget(s, userId, to, passTargets(s));
  f.chain.push(userId);
  f.from = userId;
  f.to = target;
  f.claim = claim;
  f.peeked = false;
  s.turnCount++;
  return { text: `카드를 슬쩍 보고 ${s.names(target)} 님에게 넘기며 “이건 ${monsterName(claim)}!”`, notes: [] };
};

/** 시간 초과: 건넬 사람은 아무 카드나 사실대로, 받은 사람은 아무거나 맞히기 (봤으면 아무에게나 넘기기) */
export const timeoutTurn = (s: JungleState): { actor: number; result: JungleResult } | null => {
  const id = turnUserOf(s);
  if (id === null) return null;
  if (s.phase === "give") {
    const card = pickOne(s.players[id].hand);
    const to = pickOne(activeIds(s).filter(x => x !== id));
    const r = giveCard(s, id, card, to, card);
    return { actor: id, result: { text: `⏰ 시간 초과 — ${r.text}`, notes: r.notes } };
  }
  const f = s.flight!;
  if (f.peeked) {
    const r = passCard(s, id, pickOne(passTargets(s)), f.claim);
    return { actor: id, result: { text: `⏰ 시간 초과 — ${r.text}`, notes: r.notes } };
  }
  return { actor: id, result: resolve(s, Math.random() < 0.5, true) };
};

/** 게임 중에 나감: 손패는 버린다. 남은 사람이 2명 미만이면 true (판 끝) */
export const removePlayer = (s: JungleState, userId: number): boolean => {
  const p = s.players[userId];
  if (!p || p.gone || s.over) return activeIds(s).length < 2;
  p.gone = true;
  p.hand = [];
  if (activeIds(s).length < 2) { s.over = true; return true; }
  const notes: string[] = [];
  const f = s.flight;
  const nextOf = (id: number) => {
    const ids = s.order;
    for (let i = 1; i <= ids.length; i++) { const n = ids[(ids.indexOf(id) + i) % ids.length]; if (!s.players[n].gone) return n; }
    return activeIds(s)[0];
  };
  if (s.phase === "give" && s.giver === userId) {
    setGiver(s, nextOf(userId), notes);
    s.turnCount++;
  } else if (f && (f.to === userId || f.from === userId)) {
    // 오가던 카드는 버리고, 남은 사람 중 카드를 건넨 쪽(없으면 다음 사람)이 새로 건넨다
    const giver = !s.players[f.from].gone ? f.from : !s.players[f.to].gone ? f.to : nextOf(userId);
    setGiver(s, giver, notes);
    s.turnCount++;
  }
  return false;
};

// ------------------------------------------------------------ 화면용

const counts = (cards: number[]) => {
  const c = Array(JUNGLE_KINDS).fill(0);
  for (const k of cards) c[k]++;
  return c;
};

export const toJungleView = (s: JungleState, viewerId: number | null): JungleView => {
  const f = s.flight;
  const sawIt = f && viewerId !== null && (f.chain.includes(viewerId) || (f.peeked && f.to === viewerId));
  return {
    order: s.order,
    players: s.order.map(id => {
      const p = s.players[id];
      return { userId: id, handCount: p.hand.length, pile: p.pile, gone: p.gone };
    }),
    phase: s.phase,
    turnUserId: turnUserOf(s),
    giver: s.giver,
    flight: f ? {
      origin: f.origin, from: f.from, to: f.to, claim: f.claim, chain: f.chain, peeked: f.peeked,
      card: sawIt ? f.card : null, canPass: passTargets(s).length > 0,
    } : null,
    myHand: viewerId !== null && s.players[viewerId] && !s.players[viewerId].gone ? counts(s.players[viewerId].hand) : null,
    reveal: s.reveal,
    over: s.over,
    loser: s.loser,
    loseReason: s.loseReason,
  };
};
