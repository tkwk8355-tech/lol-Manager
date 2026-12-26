// =============================================================
// 보드게임 · 도둑 잡기 진행 (서버 전용, 방 관리는 lib/boardgameGame.ts) — 규칙은 lib/mysteryShared.ts 맨 위
// - 상태는 평범한 객체라서 방이 메모리에 그대로 들고 있는다.
// - 정답 · 손패 · 보여 준 카드는 이 상태 안에만 있다. 화면에는 반드시 toMysteryView() 로 사람마다 걸러서 보낸다.
// - 기록 문장(text · notes)은 모두가 보는 채팅에 남으므로 비밀 카드 이름을 넣지 않는다.
// - 제한 시간을 새로 재야 할 때마다 turnCount 를 올린다. turnNo 는 차례(사람)가 바뀔 때만 오른다.
// =============================================================

import { randomBytes, randomInt } from "crypto";
import { BoardgameError } from "./boardgameShared";
import {
  CARETAKER_ID, CARETAKER_NAME, MYSTERY_CARDS, MYSTERY_MAX_STEPS, PEOPLE, PLACES, START_PLACE, TOOLS,
  cardName, isCard, reachable, seatsFor,
  type MysteryAnswer, type MysteryPhase, type MysterySolution, type MysteryView,
} from "./mysteryShared";

type Player = { userId: number; npc: boolean; hand: number[]; place: number | null; failed: boolean; gone: boolean };

type GuessLog = {
  id: number; kind: "guess"; by: number; person: number; tool: number; place: number;
  answers: MysteryAnswer[]; auto: boolean; card: number | null; // card: 보여 준 카드 (비밀)
};
type Log = GuessLog
  | { id: number; kind: "accuse"; by: number; person: number; tool: number; place: number; ok: boolean }
  | { id: number; kind: "leave"; by: number; cards: number[] };

export type MysteryState = {
  gameKey: string;
  order: number[];
  players: Record<number, Player>;
  solution: MysterySolution;
  publicCards: number[];
  phase: MysteryPhase;
  turn: number; // 지금 차례인 사람
  steps: number;
  pending: number | null; // 반박 카드를 고르는 사람
  log: Log[];
  nextLogId: number;
  turnNo: number;
  turnCount: number;
  over: boolean;
  winner: number | null;
  winReason: "accuse" | "last" | null;
  names: (id: number) => string;
};

export type MysteryResult = { text: string; notes: string[] };

const err = (msg: string, status = 400) => new BoardgameError(msg, status);
const pickOne = <T,>(arr: T[]): T => arr[randomInt(arr.length)];
const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const nameOf = (s: MysteryState, id: number) => (id === CARETAKER_ID ? CARETAKER_NAME : `${s.names(id)} 님`);
const listCards = (cards: number[]) => cards.map(cardName).join(" · ");

/** 아직 자리에 있는 진짜 참가자 */
const people = (s: MysteryState) => s.order.filter(id => !s.players[id].npc && !s.players[id].gone);
/** 차례가 돌아오는 사람 (고발에 실패하지 않음) */
const hunters = (s: MysteryState) => people(s).filter(id => !s.players[id].failed);
/** 지금 뭔가 해야 하는 사람 */
export const actorOf = (s: MysteryState): number | null => (s.over ? null : s.phase === "show" ? s.pending : s.turn);

// ------------------------------------------------------------ 시작

export const createMystery = (playerIds: number[], names: (id: number) => string): MysteryState => {
  const order = shuffle(playerIds);
  const first = order[0];
  if (seatsFor(order.length) > order.length) order.splice(randomInt(order.length + 1), 0, CARETAKER_ID);
  const solution = { person: pickOne(PEOPLE), tool: pickOne(TOOLS), place: pickOne(PLACES) };
  const secret = Object.values(solution);
  const deck = shuffle(MYSTERY_CARDS.map((_, i) => i).filter(c => !secret.includes(c)));
  const each = Math.floor(deck.length / order.length);
  const players: Record<number, Player> = {};
  order.forEach((id, i) => {
    const npc = id === CARETAKER_ID;
    players[id] = {
      userId: id, npc, hand: deck.slice(i * each, (i + 1) * each).sort((a, b) => a - b),
      place: npc ? null : START_PLACE, failed: false, gone: false,
    };
  });
  return {
    gameKey: randomBytes(6).toString("hex"),
    order, players, solution, publicCards: deck.slice(order.length * each).sort((a, b) => a - b),
    phase: "move", turn: first, steps: rollSteps(), pending: null, log: [], nextLogId: 1, turnNo: 1, turnCount: 1,
    over: false, winner: null, winReason: null, names,
  };
};

// ------------------------------------------------------------ 내부

const rollSteps = () => randomInt(1, MYSTERY_MAX_STEPS + 1);

const finish = (s: MysteryState, winner: number | null, reason: "accuse" | "last" | null) => {
  s.over = true;
  s.winner = winner;
  s.winReason = reason;
  s.pending = null;
};

const nextTurn = (s: MysteryState) => {
  const from = s.order.indexOf(s.turn);
  for (let i = 1; i <= s.order.length; i++) {
    const id = s.order[(from + i) % s.order.length];
    const p = s.players[id];
    if (p.npc || p.gone || p.failed) continue;
    s.turn = id;
    s.phase = "move";
    s.steps = rollSteps();
    s.pending = null;
    s.turnNo++;
    s.turnCount++;
    return;
  }
  finish(s, null, null); // 차례를 이어 갈 사람이 없다 (정상 진행에서는 오지 않는다)
};

/** 실패하지 않은 사람이 1명만 남았으면 그 사람이 이긴다 */
const checkLast = (s: MysteryState) => {
  const left = hunters(s);
  if (!s.over && left.length === 1) finish(s, left[0], "last");
  return s.over;
};

const matches = (s: MysteryState, id: number, g: GuessLog) => s.players[id].hand.filter(c => c === g.person || c === g.tool || c === g.place);
const lastGuess = (s: MysteryState): GuessLog => {
  for (let i = s.log.length - 1; i >= 0; i--) { const e = s.log[i]; if (e.kind === "guess") return e; }
  throw err("추리 기록이 없어요.", 409);
};

/** after 다음 사람부터 차례로 묻는다. 맞는 카드가 있는 첫 사람에서 멈추고, 아무도 없으면 끝낸다 */
const askFrom = (s: MysteryState, g: GuessLog, after: number, notes: string[]) => {
  const start = s.order.indexOf(after);
  s.pending = null;
  for (let i = 1; i < s.order.length; i++) {
    const id = s.order[(start + i) % s.order.length];
    if (id === g.by) break;
    const p = s.players[id];
    if (p.gone) continue;
    const can = matches(s, id, g);
    if (!can.length) { g.answers.push({ userId: id, result: "none" }); notes.push(`${nameOf(s, id)}: 없음`); continue; }
    if (p.npc) {
      g.card = pickOne(can);
      g.answers.push({ userId: id, result: "shown" });
      notes.push(`${nameOf(s, id)}이 ${nameOf(s, g.by)}에게만 카드 한 장을 보여 줬어요.`);
      break;
    }
    g.answers.push({ userId: id, result: "wait" });
    s.pending = id;
    s.phase = "show";
    s.turnCount++;
    notes.push(`${nameOf(s, id)}이 보여 줄 카드를 고르고 있어요.`);
    return;
  }
  if (g.answers.every(a => a.result === "none" || a.result === "left")) notes.push("아무도 반박하지 못했어요!");
  s.phase = "after";
  s.turnCount++;
};

const mustTurn = (s: MysteryState, userId: number, phases: MysteryPhase[]) => {
  if (s.over) throw err("게임이 끝났어요.", 409);
  if (s.turn !== userId) throw err("지금은 내 차례가 아니에요.", 409);
  if (!phases.includes(s.phase)) {
    throw err(s.phase === "show" ? "반박을 기다리는 중이에요." : s.phase === "move" ? "먼저 다른 장소로 이동해 주세요." : s.phase === "guess" ? "먼저 이 장소에서 추리해 주세요." : "이번 차례에는 이미 했어요.", 409);
  }
  return s.players[userId];
};

const show = (s: MysteryState, card: number, auto: boolean): MysteryResult => {
  const g = lastGuess(s);
  const id = s.pending!;
  g.card = card;
  g.auto = auto;
  g.answers[g.answers.length - 1] = { userId: id, result: "shown" };
  s.pending = null;
  s.phase = "after";
  s.turnCount++;
  return { text: `${auto ? "⏰ 시간 초과 — " : ""}${nameOf(s, g.by)}에게만 카드 한 장을 보여 줬어요.`, notes: [] };
};

// ------------------------------------------------------------ 행동

export const moveTo = (s: MysteryState, userId: number, place: unknown): MysteryResult => {
  const p = mustTurn(s, userId, ["move"]);
  if (!isCard(place, "place")) throw err("이동할 장소를 골라 주세요.");
  if (place === p.place) throw err("제자리에 머물 수는 없어요.");
  if (!reachable(p.place!, s.steps).includes(place)) throw err(`발걸음 ${s.steps}(으)로는 갈 수 없는 곳이에요.`);
  p.place = place;
  s.phase = "guess";
  return { text: `발걸음 ${s.steps} → ${cardName(place)}`, notes: [] };
};

export const guess = (s: MysteryState, userId: number, person: unknown, tool: unknown): MysteryResult => {
  const p = mustTurn(s, userId, ["guess"]);
  if (!isCard(person, "person")) throw err("의심되는 인물을 골라 주세요.");
  if (!isCard(tool, "tool")) throw err("의심되는 도구를 골라 주세요.");
  const g: GuessLog = { id: s.nextLogId++, kind: "guess", by: userId, person, tool, place: p.place!, answers: [], auto: false, card: null };
  s.log.push(g);
  const notes: string[] = [];
  askFrom(s, g, userId, notes);
  return { text: `추리: ${listCards([person, tool, g.place])}`, notes };
};

export const showCard = (s: MysteryState, userId: number, card: unknown): MysteryResult => {
  if (s.over) throw err("게임이 끝났어요.", 409);
  if (s.phase !== "show" || s.pending !== userId) throw err("지금은 내가 반박할 차례가 아니에요.", 409);
  if (!isCard(card) || !matches(s, userId, lastGuess(s)).includes(card)) throw err("추리에 나온 내 카드 중에서 골라 주세요.");
  return show(s, card, false);
};

export const endTurn = (s: MysteryState, userId: number): MysteryResult => {
  mustTurn(s, userId, ["after"]);
  nextTurn(s);
  return { text: "차례를 마쳤어요.", notes: [] };
};

export const accuse = (s: MysteryState, userId: number, person: unknown, tool: unknown, place: unknown): MysteryResult => {
  const p = mustTurn(s, userId, ["move", "guess", "after"]);
  if (!isCard(person, "person") || !isCard(tool, "tool") || !isCard(place, "place")) throw err("인물 · 도구 · 장소를 하나씩 골라 주세요.");
  const ok = person === s.solution.person && tool === s.solution.tool && place === s.solution.place;
  s.log.push({ id: s.nextLogId++, kind: "accuse", by: userId, person, tool, place, ok });
  const text = `최종 고발: ${listCards([person, tool, place])} → ${ok ? "정답!" : "틀렸어요."}`;
  if (ok) { finish(s, userId, "accuse"); return { text, notes: [] }; }
  p.failed = true;
  if (!checkLast(s)) nextTurn(s);
  return { text, notes: s.over ? [] : [`${nameOf(s, userId)}은 이제 차례가 없고 반박만 해요.`] };
};

/** 시간 초과: 반박 중이면 서버가 아무 카드나 보여 주고, 차례 중이면 그대로 차례를 넘긴다 */
export const timeoutTurn = (s: MysteryState): { actor: number; result: MysteryResult } | null => {
  const actor = actorOf(s);
  if (actor === null) return null;
  if (s.phase === "show") return { actor, result: show(s, pickOne(matches(s, actor, lastGuess(s))), true) };
  nextTurn(s);
  return { actor, result: { text: "⏰ 시간 초과 — 차례가 넘어갔어요.", notes: [] } };
};

/** 게임 중에 나감: 가졌던 카드를 모두에게 공개하고 이어 간다. 남은 사람이 2명 미만이면 tooFew (판 끝) */
export const removePlayer = (s: MysteryState, userId: number): { tooFew: boolean; notes: string[] } => {
  const p = s.players[userId];
  if (!p || p.npc || p.gone || s.over) return { tooFew: false, notes: [] };
  p.gone = true;
  s.log.push({ id: s.nextLogId++, kind: "leave", by: userId, cards: p.hand });
  const notes = [`공개된 카드: ${listCards(p.hand)}`];
  const wasPending = s.pending === userId;
  if (wasPending) {
    const g = lastGuess(s);
    g.answers[g.answers.length - 1] = { userId, result: "left" };
    s.pending = null;
  }
  if (people(s).length < 2) { finish(s, null, null); return { tooFew: true, notes }; }
  if (checkLast(s)) return { tooFew: false, notes };
  if (s.turn === userId) {
    // 반박을 기다리던 중이었으면 그 반박은 취소한다
    if (s.phase === "show" && s.pending !== null) lastGuess(s).answers.pop();
    nextTurn(s);
  } else if (wasPending) {
    askFrom(s, lastGuess(s), userId, notes); // 다음 사람에게 이어서 묻는다
  }
  return { tooFew: false, notes };
};

// ------------------------------------------------------------ 화면용 (사람마다 볼 수 있는 것만)

export const toMysteryView = (s: MysteryState, viewerId: number | null): MysteryView => {
  const me = viewerId !== null && viewerId !== CARETAKER_ID ? s.players[viewerId] : undefined;
  const playing = me && !me.gone ? me : null; // 구경하는 사람 · 나갔다 온 사람은 아무 비밀도 못 본다
  return {
    gameKey: s.gameKey,
    order: s.order,
    players: s.order.map(id => {
      const p = s.players[id];
      return { userId: id, name: p.npc ? CARETAKER_NAME : s.names(id), npc: p.npc, handCount: p.hand.length, place: p.place, failed: p.failed, gone: p.gone, openCards: p.gone ? p.hand : [] };
    }),
    phase: s.phase,
    turnUserId: s.over ? null : s.turn,
    actorId: actorOf(s),
    steps: s.steps,
    publicCards: s.publicCards,
    myHand: playing ? playing.hand : null,
    myChoices: playing && !s.over && s.phase === "show" && s.pending === playing.userId ? matches(s, playing.userId, lastGuess(s)) : null,
    log: s.log.map(e => {
      if (e.kind !== "guess") return e;
      const mine = !!playing && (e.by === playing.userId || e.answers.some(a => a.result === "shown" && a.userId === playing.userId));
      return { id: e.id, kind: e.kind, by: e.by, person: e.person, tool: e.tool, place: e.place, answers: e.answers, auto: e.auto, card: mine ? e.card : null };
    }),
    over: s.over,
    winner: s.winner,
    winReason: s.winReason,
    solution: s.over ? s.solution : null,
  };
};
