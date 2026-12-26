// =============================================================
// 보드게임 · 지구 한 바퀴 진행 (서버 전용, 방 관리는 lib/boardgameGame.ts) — 규칙은 lib/landShared.ts 맨 위
// - 상태는 평범한 객체라서 방이 메모리에 그대로 들고 있는다. 주사위와 엽서는 모두 서버에서 뽑는다.
// - 숨길 것은 엽서 더미 순서뿐이다. 화면에는 toLandView() 로 보낸다.
// - 제한 시간을 새로 재야 할 때마다 turnCount 를 올린다.
// =============================================================

import { randomBytes, randomInt } from "crypto";
import { BoardgameError } from "./boardgameShared";
import {
  AIRPORT_FEE, AIRPORT_MAX_STEPS, CARD_MS, CELL_COUNT, CUSTOMS_RATE, DEPOSIT, DEPOSIT_BACK, DICE_MS, ISLAND_TURNS, LAND_CELLS, LAND_DEBT_MS, LAND_PICK_MS, LAND_ROLL_MS, LAND_ROUNDS,
  LEVELS, MAX_LEVEL, POSTCARDS, LATE_BONUS, RESCUE_FEE, SALARY, START_CASH, TRAVEL_FEE,
  canBuildAt, cellsOf, costOf, countryAt, eul, investedOf, sellPriceOf, stepMs, takeoverPriceOf, tollOf, worthOf,
  type Lands, type LandMove, type LandPhase, type LandRoll, type LandView,
} from "./landShared";

type Player = { userId: number; piece: number; cash: number; pos: number; oneDie: boolean; coupon: boolean; saving: boolean; stuck: number; out: "bankrupt" | "left" | null };
type Debt = { amount: number; to: number[]; reason: string; thenTakeover: boolean };

export type LandState = {
  gameKey: string;
  order: number[];
  players: Record<number, Player>;
  lands: Lands;
  phase: LandPhase;
  turn: number;
  again: boolean;
  usedAgain: boolean; // 이번 차례에 '한 번 더'를 이미 썼다
  round: number;
  roll: LandRoll | null;
  card: LandView["card"];
  debt: Debt | null;
  moves: LandMove[];
  deck: number[];
  nextId: number;
  animMs: number; // 마지막 행동에서 말이 움직인 시간 (제한 시간에 더한다)
  turnCount: number;
  over: boolean;
  winners: number[];
  endBy: "last" | "rounds" | null;
  names: (id: number) => string;
};

export type LandResult = { text: string; notes: string[] };

const err = (msg: string, status = 400) => new BoardgameError(msg, status);
const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const nim = (s: LandState, id: number) => `${s.names(id)} 님`;
const cellName = (cell: number) => LAND_CELLS[cell].name;
export const alive = (s: LandState) => s.order.filter(id => !s.players[id].out);

export const createLand = (playerIds: number[], names: (id: number) => string): LandState => {
  const order = shuffle(playerIds);
  const players: Record<number, Player> = {};
  order.forEach((id, i) => { players[id] = { userId: id, piece: i, cash: START_CASH + i * LATE_BONUS, pos: 0, oneDie: false, coupon: false, saving: false, stuck: 0, out: null }; });
  return {
    gameKey: randomBytes(6).toString("hex"),
    order, players, lands: {}, phase: "roll", turn: order[0], again: false, usedAgain: false, round: 1,
    roll: null, card: null, debt: null, moves: [], deck: [], nextId: 1, animMs: 0, turnCount: 1,
    over: false, winners: [], endBy: null, names,
  };
};

/** 지금 단계의 제한 시간 (말이 움직이는 동안은 빼 준다) */
export const phaseMs = (s: LandState) => (s.phase === "roll" ? LAND_ROLL_MS : s.phase === "debt" ? LAND_DEBT_MS : LAND_PICK_MS);

// ------------------------------------------------------------ 내부

const setPhase = (s: LandState, phase: LandPhase) => { s.phase = phase; s.turnCount++; };

const finish = (s: LandState, endBy: "last" | "rounds") => {
  const left = alive(s);
  const top = Math.max(...left.map(id => worthOf(s.lands, id, s.players[id].cash)));
  s.over = true;
  s.endBy = endBy;
  s.winners = left.filter(id => worthOf(s.lands, id, s.players[id].cash) === top);
  s.debt = null;
  s.again = false;
};

const nextTurn = (s: LandState) => {
  if (alive(s).length < 2) { finish(s, "last"); return; }
  s.debt = null;
  s.again = false;
  s.usedAgain = false;
  let i = s.order.indexOf(s.turn);
  do {
    i++;
    if (i >= s.order.length) { i = 0; s.round++; }
  } while (s.players[s.order[i]].out);
  if (s.round > LAND_ROUNDS) { s.round = LAND_ROUNDS; finish(s, "rounds"); return; }
  s.turn = s.order[i];
  setPhase(s, "roll");
};

/** 이번 이동에서 할 일이 끝났다: 같은 눈이면 한 번 더, 아니면 다음 사람 */
const endMove = (s: LandState) => {
  if (!s.players[s.turn].out && s.again) {
    s.again = false;
    s.usedAgain = true;
    setPhase(s, "roll");
  } else nextTurn(s);
};

const releaseLands = (s: LandState, id: number) => { for (const c of cellsOf(s.lands, id)) delete s.lands[c]; };

const pay = (s: LandState, from: Player, amount: number, to: number[]) => {
  from.cash -= amount;
  // 받을 사람이 나갔으면 그 몫은 은행으로
  to.forEach((id, i) => { if (!s.players[id].out) s.players[id].cash += Math.floor(amount / to.length) + (i < amount % to.length ? 1 : 0); });
};

/** 돈 내기. 모자라면 debt 단계로, 다 팔아도 모자라면 파산시킨다 */
const charge = (s: LandState, d: Debt, notes: string[]) => {
  const p = s.players[s.turn];
  if (p.cash >= d.amount) {
    pay(s, p, d.amount, d.to);
    s.debt = null;
    afterPay(s, d);
    return;
  }
  const canSell = cellsOf(s.lands, p.userId).reduce((a, c) => a + sellPriceOf(c, s.lands[c].level), 0);
  if (p.cash + canSell >= d.amount) {
    s.debt = d;
    setPhase(s, "debt");
    notes.push(`${nim(s, p.userId)}은 ${d.amount - p.cash}만이 모자라서 나라를 팔아야 해요.`);
    return;
  }
  pay(s, p, p.cash + canSell, d.to);
  p.cash = 0;
  p.out = "bankrupt";
  s.debt = null;
  releaseLands(s, p.userId);
  notes.push(`💸 ${nim(s, p.userId)} 파산! 가진 돈을 모두 내고, 나라는 다시 빈 땅이 돼요.`);
  nextTurn(s);
};

const afterPay = (s: LandState, d: Debt) => {
  const p = s.players[s.turn];
  const land = s.lands[p.pos];
  if (d.thenTakeover && land && land.level < MAX_LEVEL && p.cash >= takeoverPriceOf(p.pos, land.level)) setPhase(s, "takeover");
  else endMove(s);
};

/** dir 방향으로 한 칸씩. 앞으로 가다가 우리 집을 지나거나 도착하면 용돈 */
const walk = (s: LandState, steps: number, notes: string[]) => {
  const p = s.players[s.turn];
  const dir = steps < 0 ? -1 : 1;
  const path = [p.pos];
  for (let i = 0; i < Math.abs(steps); i++) {
    p.pos = (p.pos + dir + CELL_COUNT) % CELL_COUNT;
    path.push(p.pos);
    if (dir > 0 && p.pos === 0) {
      p.cash += SALARY; notes.push(`우리 집을 지나 용돈 ${SALARY}만을 받았어요.`);
      if (p.saving) { p.saving = false; p.cash += DEPOSIT_BACK; notes.push(`여행 적금 ${DEPOSIT_BACK}만도 찾았어요!`); }
    }
  }
  s.moves.push({ id: s.nextId++, userId: p.userId, path });
  if (s.moves.length > 12) s.moves.shift();
  s.animMs += Math.abs(steps) * stepMs(Math.abs(steps));
};

const land = (s: LandState, notes: string[]) => {
  const p = s.players[s.turn];
  const cell = LAND_CELLS[p.pos];
  switch (cell.kind) {
    case "country": {
      const l = s.lands[p.pos];
      if (!l) {
        if (p.cash >= cell.price) setPhase(s, "buy");
        else { notes.push(`${eul(cell.name)} 사기에는 돈이 모자라요.`); endMove(s); }
      } else if (l.owner === p.userId) {
        if (canBuildAt(s.lands, p.userId, p.cash, p.pos)) setPhase(s, "build");
        else endMove(s);
      } else {
        let toll = tollOf(s.lands, p.pos);
        if (p.coupon) { p.coupon = false; toll = Math.ceil(toll / 2); notes.push("현지인 친구 덕분에 통행료가 반값!"); }
        notes.push(`${cell.name} 통행료 ${toll}만 → ${nim(s, l.owner)}`);
        charge(s, { amount: toll, to: [l.owner], reason: `${cell.name} 통행료`, thenTakeover: true }, notes);
      }
      return;
    }
    case "home":
      if (cellsOf(s.lands, p.userId).some(c => canBuildAt(s.lands, p.userId, p.cash, c))) setPhase(s, "home");
      else endMove(s);
      return;
    case "airport":
      if (p.cash >= AIRPORT_FEE) setPhase(s, "airport");
      else endMove(s);
      return;
    case "bank":
      if (!p.saving && p.cash >= DEPOSIT) setPhase(s, "bank");
      else { if (p.saving) notes.push("이미 적금을 들고 있어요."); endMove(s); }
      return;
    case "travel":
      if (p.cash >= TRAVEL_FEE) setPhase(s, "travel");
      else { notes.push("비행기표를 살 돈이 모자라요."); endMove(s); }
      return;
    case "island":
      p.stuck = ISLAND_TURNS;
      s.again = false; // 같은 눈이어도 외딴섬에 갇히면 끝
      notes.push("🏝️ 외딴섬에 떠내려왔어요!");
      endMove(s);
      return;
    case "storm":
      p.oneDie = true;
      notes.push("🌀 태풍! 다음에는 주사위를 1개만 굴릴 수 있어요.");
      endMove(s);
      return;
    case "customs": {
      const fee = Math.ceil(p.cash * CUSTOMS_RATE);
      notes.push(`세관에서 현금의 ${CUSTOMS_RATE * 100}%, ${fee}만을 냈어요.`);
      charge(s, { amount: fee, to: [], reason: "세관", thenTakeover: false }, notes);
      return;
    }
    case "postcard": {
      if (!s.deck.length) s.deck = shuffle(POSTCARDS.map((_, i) => i));
      const index = s.deck.pop()!;
      s.card = { id: s.nextId++, userId: p.userId, index };
      s.animMs += CARD_MS;
      notes.push(`💌 ${POSTCARDS[index].title}: ${POSTCARDS[index].text}`);
      POSTCARD_EFFECTS[index](s, p, notes);
    }
  }
};

type Effect = (s: LandState, p: Player, notes: string[]) => void;
const gain = (n: number): Effect => (s, p) => { p.cash += n; endMove(s); };
const lose = (n: number): Effect => (s, _p, notes) => charge(s, { amount: n, to: [], reason: "엽서", thenTakeover: false }, notes);
const go = (n: number): Effect => (s, _p, notes) => { walk(s, n, notes); land(s, notes); };
/** lib/landShared.ts 의 POSTCARDS 와 순서가 같다 */
const POSTCARD_EFFECTS: Effect[] = [
  gain(15), gain(20), lose(10), lose(12), go(3), go(-2),
  (s, p, notes) => { walk(s, CELL_COUNT - p.pos, notes); land(s, notes); },
  (s, p) => {
    for (const id of alive(s)) {
      if (id === p.userId) continue;
      const n = Math.min(5, s.players[id].cash);
      s.players[id].cash -= n;
      p.cash += n;
    }
    endMove(s);
  },
  (s, p, notes) => {
    const to = alive(s).filter(id => id !== p.userId);
    charge(s, { amount: to.length * 4, to, reason: "간식값", thenTakeover: false }, notes);
  },
  (s, p) => { p.coupon = true; endMove(s); },
  (s, p, notes) => {
    const c = cellsOf(s.lands, p.userId).filter(i => s.lands[i].level < MAX_LEVEL).sort((a, b) => countryAt(a)!.price - countryAt(b)!.price)[0];
    if (c === undefined) notes.push("올릴 곳이 없어서 목수가 그냥 돌아갔어요.");
    else { s.lands[c].level++; notes.push(`${cellName(c)}에 ${eul(LEVELS[s.lands[c].level])} 공짜로 지었어요.`); }
    endMove(s);
  },
  (s, p, notes) => {
    const n = cellsOf(s.lands, p.userId).reduce((a, i) => a + s.lands[i].level, 0) * 3;
    charge(s, { amount: n, to: [], reason: "수리비", thenTakeover: false }, notes);
  },
  (s, p, notes) => {
    for (let i = 1; i < CELL_COUNT; i++) {
      const c = (p.pos + i) % CELL_COUNT;
      if (countryAt(c) && !s.lands[c]) { walk(s, i, notes); land(s, notes); return; }
    }
    notes.push("빈 나라가 없어서 그대로 있어요.");
    endMove(s);
  },
  (s, p) => { p.oneDie = true; endMove(s); },
];

const must = (s: LandState, userId: number, phases: LandPhase[]) => {
  if (s.over) throw err("게임이 끝났어요.", 409);
  if (s.turn !== userId) throw err("지금은 내 차례가 아니에요.", 409);
  if (!phases.includes(s.phase)) throw err(s.phase === "roll" ? "먼저 주사위를 굴려 주세요." : "지금은 할 수 없는 행동이에요.", 409);
  s.animMs = 0;
  return s.players[userId];
};

const buildAt = (s: LandState, p: Player, cell: number): string => {
  const l = s.lands[cell];
  l.level++;
  const cost = costOf(cell, l.level);
  p.cash -= cost;
  return `🔨 ${cellName(cell)}에 ${LEVELS[l.level]} 짓기 (−${cost}만)`;
};

// ------------------------------------------------------------ 행동

export const rollDice = (s: LandState, userId: number, count: unknown): LandResult => {
  const p = must(s, userId, ["roll"]);
  if (count !== 1 && count !== 2) throw err("주사위를 몇 개 굴릴지 골라 주세요.");
  if (p.stuck > 0) return raft(s, p);
  if (count === 2 && p.oneDie) throw err("이번에는 주사위를 1개만 굴릴 수 있어요.");
  const dice = Array.from({ length: count }, () => randomInt(1, 7));
  const sum = dice.reduce((a, b) => a + b, 0);
  p.oneDie = false;
  s.card = null;
  s.roll = { id: s.nextId++, userId, dice };
  s.again = count === 2 && dice[0] === dice[1] && !s.usedAgain;
  s.animMs = DICE_MS;
  const text = `🎲 ${dice.join(" + ")}${count === 2 ? ` = ${sum}` : ""} → ${cellName((p.pos + sum) % CELL_COUNT)}`;
  const notes: string[] = [];
  if (s.again) notes.push("같은 눈! 이번 이동이 끝나면 한 번 더 굴려요.");
  walk(s, sum, notes);
  land(s, notes);
  return { text, notes };
};

/** 외딴섬에서 뗏목 띄우기: 주사위 2개가 같은 눈이면 그만큼 나아가고, 아니면 한 번 쉰다 */
const raft = (s: LandState, p: Player): LandResult => {
  const dice = [randomInt(1, 7), randomInt(1, 7)];
  s.card = null;
  s.roll = { id: s.nextId++, userId: p.userId, dice };
  s.again = false;
  s.animMs = DICE_MS;
  const notes: string[] = [];
  if (dice[0] === dice[1]) {
    p.stuck = 0;
    notes.push("같은 눈! 뗏목을 타고 외딴섬을 빠져나왔어요.");
    walk(s, dice[0] * 2, notes);
    land(s, notes);
  } else {
    p.stuck--;
    notes.push(p.stuck > 0 ? "파도에 밀려 돌아왔어요. 다음 차례에 다시 해 봐요." : "지나가던 배가 봤어요! 다음 차례에는 그냥 나갈 수 있어요.");
    nextTurn(s);
  }
  return { text: `🛶 뗏목 띄우기 ${dice.join(" + ")}`, notes };
};

/** 외딴섬에서 구조선 부르기: 요금을 내면 바로 평소처럼 굴린다 */
export const callRescue = (s: LandState, userId: number): LandResult => {
  const p = must(s, userId, ["roll"]);
  if (p.stuck < 1) throw err("외딴섬에 있을 때만 부를 수 있어요.");
  if (p.cash < RESCUE_FEE) throw err("구조선을 부를 돈이 모자라요.");
  p.cash -= RESCUE_FEE;
  p.stuck = 0;
  setPhase(s, "roll");
  return { text: `🚤 구조선 부르기 (−${RESCUE_FEE}만)`, notes: [] };
};

/** 사기 · 짓기 · 사들이기 · 적금 묻는 말에 답한다 */
export const answer = (s: LandState, userId: number, yes: unknown): LandResult => {
  const p = must(s, userId, ["buy", "build", "takeover", "bank"]);
  const cell = p.pos, name = cellName(cell), phase = s.phase;
  if (yes !== true) {
    endMove(s);
    return { text: phase === "buy" ? `${eul(name)} 사지 않았어요.` : phase === "build" ? "건물을 짓지 않았어요." : phase === "bank" ? "적금을 들지 않았어요." : `${eul(name)} 사들이지 않았어요.`, notes: [] };
  }
  let text: string;
  if (phase === "buy") {
    const cost = costOf(cell, 0);
    p.cash -= cost;
    s.lands[cell] = { owner: userId, level: 0 };
    text = `🚩 ${name} 구입 (−${cost}만)`;
    if (canBuildAt(s.lands, userId, p.cash, cell)) { setPhase(s, "build"); return { text, notes: [] }; } // 산 자리에서 바로 카페까지
  } else if (phase === "bank") {
    p.cash -= DEPOSIT;
    p.saving = true;
    text = `🐷 여행 적금 들기 (−${DEPOSIT}만)`;
  } else if (phase === "build") {
    text = buildAt(s, p, cell);
  } else {
    const l = s.lands[cell];
    const cost = takeoverPriceOf(cell, l.level);
    text = `🤝 ${nim(s, l.owner)}의 ${eul(name)} ${cost}만에 사들였어요!`;
    pay(s, p, cost, [l.owner]);
    l.owner = userId;
  }
  endMove(s);
  return { text, notes: [] };
};

/** 우리 집: 지을 나라 고르기 / 환승 공항 · 자유 항공권: 갈 칸 고르기. null 이면 안 한다 */
export const pickCell = (s: LandState, userId: number, cell: unknown): LandResult => {
  const p = must(s, userId, ["home", "airport", "travel"]);
  if (cell === null) {
    const text = s.phase === "home" ? "건물을 짓지 않았어요." : s.phase === "travel" ? "항공권을 쓰지 않았어요." : "환승하지 않았어요.";
    endMove(s);
    return { text, notes: [] };
  }
  if (typeof cell !== "number" || !Number.isInteger(cell) || !LAND_CELLS[cell]) throw err("칸을 골라 주세요.");
  if (s.phase === "home") {
    if (!canBuildAt(s.lands, userId, p.cash, cell)) throw err("그곳에는 지을 수 없어요.");
    const text = buildAt(s, p, cell);
    endMove(s);
    return { text, notes: [] };
  }
  const steps = (cell - p.pos + CELL_COUNT) % CELL_COUNT;
  const travel = s.phase === "travel";
  if (steps < 1) throw err("다른 칸을 골라 주세요.");
  if (!travel && steps > AIRPORT_MAX_STEPS) throw err(`${AIRPORT_MAX_STEPS}칸 앞까지만 갈 수 있어요.`);
  const fee = travel ? TRAVEL_FEE : AIRPORT_FEE;
  p.cash -= fee;
  const notes: string[] = [];
  walk(s, steps, notes);
  land(s, notes);
  return { text: `✈️ ${cellName(cell)}까지 ${travel ? "자유 항공권으로 이동" : "환승"} (−${fee}만)`, notes };
};

/** 돈이 모자랄 때 나라 팔기. 갚을 만큼 모이면 바로 낸다 */
export const sellLand = (s: LandState, userId: number, cell: unknown): LandResult => {
  const p = must(s, userId, ["debt"]);
  const l = typeof cell === "number" ? s.lands[cell] : undefined;
  if (!l || l.owner !== userId) throw err("팔 나라를 골라 주세요.");
  const got = sellPriceOf(cell as number, l.level);
  delete s.lands[cell as number];
  p.cash += got;
  const notes: string[] = [];
  const d = s.debt!;
  if (p.cash >= d.amount) {
    notes.push(`${d.reason} ${d.amount}만을 냈어요.`);
    charge(s, d, notes);
  }
  return { text: `${eul(cellName(cell as number))} 팔았어요 (+${got}만)`, notes };
};

/** 시간 초과: 주사위는 대신 굴리고, 묻는 말은 '안 함', 빚은 싼 나라부터 판다 */
export const timeoutTurn = (s: LandState): { actor: number; result: LandResult } | null => {
  if (s.over) return null;
  const actor = s.turn;
  let r: LandResult;
  if (s.phase === "roll") r = rollDice(s, actor, s.players[actor].oneDie ? 1 : 2);
  else if (s.phase === "debt") {
    const texts: string[] = [], notes: string[] = [];
    while (!s.over && s.phase === "debt" && s.turn === actor) {
      const cheapest = cellsOf(s.lands, actor).sort((a, b) => investedOf(a, s.lands[a].level) - investedOf(b, s.lands[b].level))[0];
      const one = sellLand(s, actor, cheapest);
      texts.push(one.text);
      notes.push(...one.notes);
    }
    r = { text: texts.join(" · "), notes };
  } else if (s.phase === "home" || s.phase === "airport" || s.phase === "travel") r = pickCell(s, actor, null);
  else r = answer(s, actor, false);
  return { actor, result: { text: `⏰ 시간 초과 — ${r.text}`, notes: r.notes } };
};

/** 게임 중에 나감: 나라는 빈 땅이 되고 이어서 한다. 한 명만 남으면 그 사람이 이긴다 */
export const removePlayer = (s: LandState, userId: number) => {
  const p = s.players[userId];
  if (!p || p.out || s.over) return;
  p.out = "left";
  p.cash = 0;
  releaseLands(s, userId);
  s.animMs = 0;
  if (alive(s).length < 2) finish(s, "last");
  else if (s.turn === userId) nextTurn(s);
  else if (s.phase === "takeover" && !s.lands[s.players[s.turn].pos]) endMove(s); // 사들이려던 나라의 주인이 나갔다
};

export const toLandView = (s: LandState): LandView => ({
  gameKey: s.gameKey,
  order: s.order,
  players: s.order.map(id => {
    const p = s.players[id];
    return { ...p, name: s.names(id), worth: worthOf(s.lands, id, p.cash) };
  }),
  lands: s.lands,
  phase: s.phase,
  turnUserId: s.over ? null : s.turn,
  again: s.again,
  round: s.round,
  roll: s.roll,
  card: s.card,
  debt: s.debt ? { amount: s.debt.amount, to: s.debt.to, reason: s.debt.reason } : null,
  moves: s.moves,
  over: s.over,
  winners: s.winners,
  endBy: s.endBy,
});
