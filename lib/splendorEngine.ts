// =============================================================
// 보드게임 · 스플렌더 진행 (서버 전용, 방 관리는 lib/boardgameGame.ts)
// - 한 차례에 한 가지만: ① 보석 가져오기(다른 색 3개 / 같은 색 2개) ② 카드 찜하기(+황금 1개)
//   ③ 카드 사기(펼쳐진 카드 또는 내가 찜한 카드)
// - 차례가 끝날 때 토큰이 10개를 넘으면 넘은 만큼 돌려줘야 차례가 끝난다 (phase "discard").
// - 차례 끝에 귀족 조건을 채우면 귀족이 찾아온다 (+3점, 여럿이면 남은 것 중 먼저 놓인 것 하나).
// - 누가 15점 이상이 되면 그 바퀴의 마지막 사람까지 하고 끝. 점수가 같으면 산 카드가 적은 사람이 이긴다.
// - 상태는 평범한 객체라서 방이 메모리에 그대로 들고 있는다.
// =============================================================

import { BoardgameError } from "./boardgameShared";
import {
  BOARD_SLOTS, GEMS, GEM_LABEL, GOLD_TOKENS, MAX_RESERVED, MAX_TOKENS, SPLENDOR_CARDS, SPLENDOR_NOBLES, TOKEN_COLORS, WIN_POINTS,
  bonusOf, emptyTokens, gemTokensFor, nobleVisits, paymentFor, takeProblem, tokenTotal,
  type Gem, type SplendorCard, type SplendorNoble, type SplendorPhase, type SplendorView, type Tier, type TokenColor, type Tokens,
} from "./splendorShared";

type Reserved = { card: SplendorCard; blind: boolean }; // blind: 덱에서 몰래 찜한 카드 (남에겐 안 보임)

type Player = {
  userId: number;
  tokens: Tokens;
  cards: SplendorCard[];
  reserved: Reserved[];
  nobles: SplendorNoble[];
  gone: boolean;
};

export type SplendorState = {
  order: number[]; // 처음 정한 차례 순서 (나간 사람도 남아 있고 gone 으로 건너뛴다)
  players: Record<number, Player>;
  bank: Tokens;
  decks: Record<Tier, SplendorCard[]>;
  board: Record<Tier, (SplendorCard | null)[]>;
  nobles: SplendorNoble[];
  turnIdx: number;
  phase: SplendorPhase;
  round: number;
  turnCount: number; // 차례가 넘어갈 때마다 +1 (방이 제한 시간을 다시 잴 때 쓴다)
  finalRound: boolean;
  over: boolean;
  winners: number[];
  lastMove: SplendorView["lastMove"];
  moveSeq: number;
};

const err = (msg: string, status = 400) => new BoardgameError(msg, status);

const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

export const pointsOf = (p: Player) => p.cards.reduce((s, c) => s + c.points, 0) + p.nobles.reduce((s, n) => s + n.points, 0);
const activeIds = (s: SplendorState) => s.order.filter(id => !s.players[id].gone);
export const turnUserOf = (s: SplendorState): number | null => (s.over ? null : s.order[s.turnIdx] ?? null);

// ------------------------------------------------------------ 시작

export const createSplendor = (playerIds: number[]): SplendorState => {
  const order = shuffle(playerIds);
  const n = gemTokensFor(order.length);
  const bank = emptyTokens();
  for (const g of GEMS) bank[g] = n;
  bank.gold = GOLD_TOKENS;
  const decks = {
    1: shuffle(SPLENDOR_CARDS.filter(c => c.tier === 1)),
    2: shuffle(SPLENDOR_CARDS.filter(c => c.tier === 2)),
    3: shuffle(SPLENDOR_CARDS.filter(c => c.tier === 3)),
  } as Record<Tier, SplendorCard[]>;
  const board = { 1: [], 2: [], 3: [] } as Record<Tier, (SplendorCard | null)[]>;
  for (const t of [1, 2, 3] as Tier[]) for (let i = 0; i < BOARD_SLOTS; i++) board[t].push(decks[t].pop() ?? null);
  const players: Record<number, Player> = {};
  for (const id of order) players[id] = { userId: id, tokens: emptyTokens(), cards: [], reserved: [], nobles: [], gone: false };
  return {
    order, players, bank, decks, board,
    nobles: shuffle(SPLENDOR_NOBLES).slice(0, order.length + 1),
    turnIdx: 0, phase: "move", round: 1, turnCount: 0, finalRound: false, over: false, winners: [],
    lastMove: null, moveSeq: 0,
  };
};

// ------------------------------------------------------------ 내부 도우미

const me = (s: SplendorState, userId: number, phase: SplendorPhase = "move") => {
  if (s.over) throw err("게임이 끝났어요.", 409);
  if (turnUserOf(s) !== userId) throw err("내 차례가 아니에요.", 409);
  if (s.phase !== phase) throw err(s.phase === "discard" ? "먼저 넘친 토큰을 돌려주세요." : "지금은 할 수 없어요.", 409);
  return s.players[userId];
};

const record = (s: SplendorState, userId: number, text: string, cardId?: number) => {
  s.lastMove = { userId, text, cardId, seq: ++s.moveSeq };
  return text;
};

const findOnBoard = (s: SplendorState, cardId: number): { tier: Tier; idx: number } | null => {
  for (const t of [1, 2, 3] as Tier[]) {
    const idx = s.board[t].findIndex(c => c?.id === cardId);
    if (idx >= 0) return { tier: t, idx };
  }
  return null;
};

const refill = (s: SplendorState, tier: Tier, idx: number) => { s.board[tier][idx] = s.decks[tier].pop() ?? null; };

const tokensText = (t: Partial<Tokens>) =>
  TOKEN_COLORS.filter(c => (t[c] ?? 0) > 0).map(c => `${GEM_LABEL[c]}${(t[c] ?? 0) > 1 ? ` ${t[c]}` : ""}`).join(" · ");

/** 다음 차례로 (나간 사람 건너뜀). 바퀴가 다 돌았는데 마지막 바퀴였으면 끝 */
const advanceTurn = (s: SplendorState) => {
  s.phase = "move";
  s.turnCount++;
  const n = s.order.length;
  let idx = s.turnIdx;
  for (let k = 0; k < n; k++) {
    idx++;
    if (idx >= n) { // 한 바퀴 끝 (첫 차례 사람이 나갔어도 바퀴는 순서 기준)
      idx = 0;
      if (s.finalRound) { finish(s); return; }
      s.round++;
    }
    if (!s.players[s.order[idx]].gone) { s.turnIdx = idx; return; }
  }
  finish(s);
};

const finish = (s: SplendorState) => {
  s.over = true;
  const alive = activeIds(s);
  if (alive.length === 0) { s.winners = []; return; }
  const score = (id: number) => pointsOf(s.players[id]);
  const best = Math.max(...alive.map(score));
  const top = alive.filter(id => score(id) === best);
  const fewest = Math.min(...top.map(id => s.players[id].cards.length));
  s.winners = top.filter(id => s.players[id].cards.length === fewest);
};

/** 차례 마무리: 토큰이 넘치면 돌려주기 단계, 아니면 귀족 확인 → 15점 확인 → 다음 사람 */
const endTurn = (s: SplendorState, p: Player): string[] => {
  if (tokenTotal(p.tokens) > MAX_TOKENS) { s.phase = "discard"; return []; }
  const notes: string[] = [];
  const bonus = bonusOf(p.cards);
  const visitor = s.nobles.find(n => nobleVisits(n, bonus));
  if (visitor) {
    s.nobles = s.nobles.filter(n => n !== visitor);
    p.nobles.push(visitor);
    notes.push(`👑 귀족이 찾아왔어요! (+${visitor.points}점)`);
  }
  if (!s.finalRound && pointsOf(p) >= WIN_POINTS) {
    s.finalRound = true;
    notes.push(`🔔 ${WIN_POINTS}점 달성! 이번 바퀴까지만 하고 끝나요.`);
  }
  advanceTurn(s);
  return notes;
};

// ------------------------------------------------------------ 행동 (돌려주는 글은 채팅 진행 기록에 쓴다)

export type MoveResult = { text: string; notes: string[] };

/** ① 보석 가져오기 */
export const takeTokens = (s: SplendorState, userId: number, pick: Gem[]): MoveResult => {
  const p = me(s, userId);
  const problem = takeProblem(pick, s.bank);
  if (problem) throw err(problem);
  const got: Partial<Tokens> = {};
  for (const g of pick) { s.bank[g]--; p.tokens[g]++; got[g] = (got[g] ?? 0) + 1; }
  const text = record(s, userId, `보석 가져감: ${tokensText(got)}`);
  return { text, notes: endTurn(s, p) };
};

/** ② 카드 찜하기: 펼쳐진 카드(cardId) 또는 덱 맨 위(tier) */
export const reserveCard = (s: SplendorState, userId: number, target: { cardId?: number; tier?: Tier }): MoveResult => {
  const p = me(s, userId);
  if (p.reserved.length >= MAX_RESERVED) throw err(`찜은 ${MAX_RESERVED}장까지만 할 수 있어요.`);
  let card: SplendorCard;
  let blind = false;
  if (target.cardId !== undefined) {
    const at = findOnBoard(s, target.cardId);
    if (!at) throw err("그 카드는 이미 없어요.", 409);
    card = s.board[at.tier][at.idx]!;
    refill(s, at.tier, at.idx);
  } else if (target.tier === 1 || target.tier === 2 || target.tier === 3) {
    const top = s.decks[target.tier].pop();
    if (!top) throw err("그 단계 덱에 카드가 없어요.", 409);
    card = top;
    blind = true;
  } else throw err("찜할 카드를 골라 주세요.");
  p.reserved.push({ card, blind });
  const gold = s.bank.gold > 0;
  if (gold) { s.bank.gold--; p.tokens.gold++; }
  const what = blind ? `${card.tier}단계 덱에서 한 장` : `${card.tier}단계 ${GEM_LABEL[card.bonus]} 카드`;
  const text = record(s, userId, `찜하기: ${what}${gold ? " (+황금 1)" : ""}`, blind ? undefined : card.id);
  return { text, notes: endTurn(s, p) };
};

/** ③ 카드 사기 (펼쳐진 카드 또는 내가 찜한 카드) */
export const buyCard = (s: SplendorState, userId: number, cardId: number): MoveResult => {
  const p = me(s, userId);
  const at = findOnBoard(s, cardId);
  const rIdx = p.reserved.findIndex(r => r.card.id === cardId);
  const card = at ? s.board[at.tier][at.idx]! : rIdx >= 0 ? p.reserved[rIdx].card : null;
  if (!card) throw err("그 카드는 살 수 없어요. (이미 팔렸거나 내 찜이 아니에요)", 409);
  const pay = paymentFor(card, p.tokens, bonusOf(p.cards));
  if (!pay) throw err("보석이 모자라요.");
  for (const c of TOKEN_COLORS) { p.tokens[c] -= pay[c]; s.bank[c] += pay[c]; }
  p.cards.push(card);
  if (at) refill(s, at.tier, at.idx);
  else p.reserved.splice(rIdx, 1);
  const paid = tokensText(pay);
  const text = record(s, userId,
    `${rIdx >= 0 && !at ? "찜한 카드 구매" : "카드 구매"}: ${card.tier}단계 ${GEM_LABEL[card.bonus]}${card.points ? ` (+${card.points}점)` : ""}${paid ? ` · 낸 보석 ${paid}` : " · 공짜!"}`,
    card.id);
  return { text, notes: endTurn(s, p) };
};

/** 토큰이 10개를 넘었을 때 하나씩 돌려주기. 10개가 되면 차례가 끝난다 */
export const discardToken = (s: SplendorState, userId: number, color: TokenColor): MoveResult | null => {
  const p = me(s, userId, "discard");
  if (!TOKEN_COLORS.includes(color) || p.tokens[color] < 1) throw err("그 색 토큰이 없어요.");
  p.tokens[color]--;
  s.bank[color]++;
  if (tokenTotal(p.tokens) > MAX_TOKENS) return null;
  return { text: record(s, userId, "넘친 토큰을 돌려줬어요."), notes: endTurn(s, p) };
};

/** 할 게 없을 때 차례 넘기기 */
export const passTurn = (s: SplendorState, userId: number): MoveResult => {
  const p = me(s, userId);
  const text = record(s, userId, "차례를 넘겼어요.");
  return { text, notes: endTurn(s, p) };
};

/** 시간 초과: 돌려주기 중이면 많은 색부터 자동으로 돌려주고, 아니면 차례를 넘긴다 */
export const timeoutTurn = (s: SplendorState): MoveResult | null => {
  const id = turnUserOf(s);
  if (id === null) return null;
  const p = s.players[id];
  if (s.phase === "discard") {
    while (tokenTotal(p.tokens) > MAX_TOKENS) {
      const most = [...GEMS].sort((a, b) => p.tokens[b] - p.tokens[a])[0];
      const c: TokenColor = p.tokens[most] > 0 ? most : "gold";
      p.tokens[c]--; s.bank[c]++;
    }
    return { text: record(s, id, "⏰ 시간 초과 — 넘친 토큰을 자동으로 돌려줬어요."), notes: endTurn(s, p) };
  }
  return { text: record(s, id, "⏰ 시간 초과로 차례를 넘겼어요."), notes: endTurn(s, p) };
};

/** 게임 중에 나감: 토큰은 은행으로, 찜한 카드는 버린다. 남은 사람이 1명 이하가 되면 true */
export const removePlayer = (s: SplendorState, userId: number): boolean => {
  const p = s.players[userId];
  if (!p || p.gone) return activeIds(s).length < 2;
  const wasTurn = turnUserOf(s) === userId;
  for (const c of TOKEN_COLORS) { s.bank[c] += p.tokens[c]; p.tokens[c] = 0; }
  p.reserved = [];
  p.gone = true;
  if (activeIds(s).length < 2) { s.over = true; s.winners = []; return true; }
  if (wasTurn && !s.over) advanceTurn(s);
  return false;
};

// ------------------------------------------------------------ 화면용

export const toSplendorView = (s: SplendorState, viewerId: number | null): SplendorView => ({
  order: s.order,
  turnUserId: turnUserOf(s),
  phase: s.phase,
  finalRound: s.finalRound,
  round: s.round,
  bank: s.bank,
  board: s.board,
  deckCount: { 1: s.decks[1].length, 2: s.decks[2].length, 3: s.decks[3].length },
  nobles: s.nobles,
  players: s.order.map(id => {
    const p = s.players[id];
    return {
      userId: id,
      tokens: p.tokens,
      bonus: bonusOf(p.cards),
      points: pointsOf(p),
      cardCount: p.cards.length,
      reserved: p.reserved.map(r => (r.blind && id !== viewerId && !s.over ? { hidden: true as const, tier: r.card.tier } : { card: r.card })),
      nobles: p.nobles,
      gone: p.gone,
    };
  }),
  lastMove: s.lastMove,
  winners: s.winners,
});
