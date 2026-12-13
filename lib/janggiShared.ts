// =============================================================
// 장기: 서버/화면이 함께 쓰는 상수 · 규칙 · 타입
// - 9 × 10 판(교차점 90개). 초(楚)가 먼저 둔다. 아래쪽이 초, 위쪽이 한(漢).
// - 시작 전에 두 대국자가 각자 상차림(마 · 상 위치)을 고른다: 마상마상 · 마상상마 · 상마상마 · 상마마상.
//   (자기 쪽에서 봤을 때 왼쪽 → 오른쪽 순서. 정해진 시간 안에 안 고르면 마상마상)
// - 궁 · 사는 궁성 밖으로 못 나간다. 궁성 안에서는 대각선(빗금)을 따라서도 움직인다.
// - 포는 다른 기물 하나(포 말고)를 넘어서만 움직이고, 포는 넘을 수도 잡을 수도 없다.
// - 자기 궁이 장군 받는 수는 둘 수 없다. 상대가 둘 수가 없으면: 장군이면 외통(승리), 아니면 무승부.
// - MAX_MOVES 수가 되면 남은 기물 점수로 승부 (차13 포7 마5 상3 사3 졸2, 한은 덤 1.5).
// - 한 수에 TURN_MS 안에 두지 않으면 시간패.
// =============================================================

export const JANGGI_COLS = 9;
export const JANGGI_ROWS = 10;
export const JANGGI_CELLS = JANGGI_COLS * JANGGI_ROWS;
export const TURN_MS = 60_000;
export const SETUP_MS = 30_000;
export const MAX_IN_ROOM = 10; // 대국자 2명 + 관전자
export const MAX_MOVES = 200;

// 판돈: 시작할 때 두 사람에게서 똑같이 빼 두고, 이긴 사람이 합계(2배)를 가져간다. 무승부면 돌려준다.
export const JANGGI_BET_OPTIONS = [0, 10, 30, 50, 100, 200, 500] as const;
export const JANGGI_RANK_MIN_GAMES = { week: 3, all: 5 } as const;

export class JanggiGameError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// ------------------------------ 진영 · 기물 ------------------------------

export type Side = 1 | 2;
export const CHO: Side = 1;
export const HAN: Side = 2;
export const SIDE_NAME: Record<Side, string> = { 1: "초", 2: "한" };
export const other = (s: Side): Side => (s === CHO ? HAN : CHO);

export const KING = 1, GUARD = 2, ELEPHANT = 3, HORSE = 4, CHARIOT = 5, CANNON = 6, SOLDIER = 7;
export type PieceType = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** 0 빈칸, 그 밖에는 진영 × 10 + 종류 (11~17 초, 21~27 한) */
export type Piece = number;
export const pieceOf = (side: Side, type: PieceType): Piece => side * 10 + type;
export const sideOf = (p: Piece): Side | null => (p ? (Math.floor(p / 10) as Side) : null);
export const typeOf = (p: Piece): PieceType => (p % 10) as PieceType;

export const PIECE_HANJA: Record<Side, Record<PieceType, string>> = {
  1: { 1: "楚", 2: "士", 3: "象", 4: "馬", 5: "車", 6: "包", 7: "卒" },
  2: { 1: "漢", 2: "士", 3: "象", 4: "馬", 5: "車", 6: "包", 7: "兵" },
};
export const PIECE_HANGUL: Record<Side, Record<PieceType, string>> = {
  1: { 1: "초", 2: "사", 3: "상", 4: "마", 5: "차", 6: "포", 7: "졸" },
  2: { 1: "한", 2: "사", 3: "상", 4: "마", 5: "차", 6: "포", 7: "병" },
};
export const PIECE_SCORE: Record<PieceType, number> = { 1: 0, 2: 3, 3: 3, 4: 5, 5: 13, 6: 7, 7: 2 };
export const PIECE_COUNT: Record<PieceType, number> = { 1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 5 };
export const HAN_BONUS = 1.5;

// ------------------------------ 상차림 ------------------------------

export const FORMATIONS = ["마상마상", "마상상마", "상마상마", "상마마상"] as const;
export type Formation = (typeof FORMATIONS)[number];
export const DEFAULT_FORMATION: Formation = "마상마상";
export const isFormation = (v: unknown): v is Formation => (FORMATIONS as readonly unknown[]).includes(v);

/** 마 · 상이 놓이는 x 좌표 — 그 진영 사람이 자기 쪽에서 봤을 때 왼쪽 → 오른쪽 순서 */
export const FORMATION_SLOTS: Record<Side, readonly number[]> = { 1: [1, 2, 6, 7], 2: [7, 6, 2, 1] };
export const BACK_ROW: Record<Side, number> = { 1: 9, 2: 0 };

export const idxOf = (x: number, y: number) => y * JANGGI_COLS + x;

export const initialBoard = (cho: Formation, han: Formation): Piece[] => {
  const b: Piece[] = Array.from({ length: JANGGI_CELLS }, () => 0);
  const setSide = (side: Side, formation: Formation) => {
    const back = BACK_ROW[side], dir = side === CHO ? -1 : 1;
    b[idxOf(0, back)] = b[idxOf(8, back)] = pieceOf(side, CHARIOT);
    b[idxOf(3, back)] = b[idxOf(5, back)] = pieceOf(side, GUARD);
    b[idxOf(4, back + dir)] = pieceOf(side, KING);
    b[idxOf(1, back + dir * 2)] = b[idxOf(7, back + dir * 2)] = pieceOf(side, CANNON);
    for (const x of [0, 2, 4, 6, 8]) b[idxOf(x, back + dir * 3)] = pieceOf(side, SOLDIER);
    FORMATION_SLOTS[side].forEach((x, i) => {
      b[idxOf(x, back)] = pieceOf(side, formation[i] === "마" ? HORSE : ELEPHANT);
    });
  };
  setSide(CHO, cho);
  setSide(HAN, han);
  return b;
};

// ------------------------------ 움직임 ------------------------------

const onBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < JANGGI_COLS && y < JANGGI_ROWS;
/** 궁성: x 3~5, 한은 y 0~2 · 초는 y 7~9 */
const palaceOf = (x: number, y: number): Side | null =>
  x < 3 || x > 5 ? null : y >= 0 && y <= 2 ? HAN : y >= 7 && y <= 9 ? CHO : null;
const isPalaceCenter = (x: number, y: number) => x === 4 && (y === 1 || y === 8);
/** 궁성 빗금을 따라 (x,y) → (x+dx,y+dy)로 갈 수 있는지: 같은 궁성 안이고 한쪽이 궁성 가운데여야 한다. */
const diagLinked = (x: number, y: number, dx: number, dy: number) => {
  const p = palaceOf(x, y);
  return p !== null && p === palaceOf(x + dx, y + dy) && (isPalaceCenter(x, y) || isPalaceCenter(x + dx, y + dy));
};

const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** 자기 궁이 장군 받는지는 보지 않은 움직임 */
export const pseudoMoves = (board: ArrayLike<Piece>, from: number): number[] => {
  const p = board[from];
  if (!p) return [];
  const side = sideOf(p)!, type = typeOf(p);
  const x = from % JANGGI_COLS, y = Math.floor(from / JANGGI_COLS);
  const out: number[] = [];
  const at = (nx: number, ny: number) => board[idxOf(nx, ny)];
  const add = (nx: number, ny: number) => {
    if (!onBoard(nx, ny)) return;
    const q = at(nx, ny);
    if (!q || sideOf(q) !== side) out.push(idxOf(nx, ny));
  };
  // 한 방향으로 한 칸씩 나아가며 칸을 돌려준다 (diag면 궁성 빗금이 이어질 때만)
  const ray = (dx: number, dy: number, diag: boolean) => {
    const cells: [number, number][] = [];
    let cx = x, cy = y;
    while (onBoard(cx + dx, cy + dy) && (!diag || diagLinked(cx, cy, dx, dy))) {
      cx += dx; cy += dy;
      cells.push([cx, cy]);
    }
    return cells;
  };
  const lines = () => [...ORTH.map(([dx, dy]) => ray(dx, dy, false)), ...DIAG.map(([dx, dy]) => ray(dx, dy, true))];

  switch (type) {
    case KING:
    case GUARD:
      for (const [dx, dy] of ORTH) if (palaceOf(x + dx, y + dy) === side) add(x + dx, y + dy);
      for (const [dx, dy] of DIAG) if (diagLinked(x, y, dx, dy)) add(x + dx, y + dy);
      break;
    case SOLDIER: {
      const fy = side === CHO ? -1 : 1;
      add(x, y + fy); add(x + 1, y); add(x - 1, y);
      for (const dx of [1, -1]) if (diagLinked(x, y, dx, fy)) add(x + dx, y + fy);
      break;
    }
    case HORSE:
      for (const [dx, dy] of ORTH) {
        if (!onBoard(x + dx, y + dy) || at(x + dx, y + dy)) continue; // 멱
        for (const s of [-1, 1]) {
          const ex = dx === 0 ? s : dx, ey = dy === 0 ? s : dy;
          add(x + dx + ex, y + dy + ey);
        }
      }
      break;
    case ELEPHANT:
      for (const [dx, dy] of ORTH) {
        if (!onBoard(x + dx, y + dy) || at(x + dx, y + dy)) continue;
        for (const s of [-1, 1]) {
          const ex = dx === 0 ? s : dx, ey = dy === 0 ? s : dy;
          const mx = x + dx + ex, my = y + dy + ey;
          if (!onBoard(mx, my) || at(mx, my)) continue;
          add(mx + ex, my + ey);
        }
      }
      break;
    case CHARIOT:
      for (const line of lines()) {
        for (const [cx, cy] of line) {
          const q = at(cx, cy);
          if (!q) { out.push(idxOf(cx, cy)); continue; }
          if (sideOf(q) !== side) out.push(idxOf(cx, cy));
          break;
        }
      }
      break;
    case CANNON:
      for (const line of lines()) {
        let jumped = false;
        for (const [cx, cy] of line) {
          const q = at(cx, cy);
          if (!jumped) {
            if (!q) continue;
            if (typeOf(q) === CANNON) break; // 포는 포를 넘지 못한다
            jumped = true;
            continue;
          }
          if (!q) { out.push(idxOf(cx, cy)); continue; }
          if (sideOf(q) !== side && typeOf(q) !== CANNON) out.push(idxOf(cx, cy)); // 포는 포를 잡지 못한다
          break;
        }
      }
      break;
  }
  return out;
};

export const applyMove = (board: ArrayLike<Piece>, from: number, to: number): Piece[] => {
  const b = Array.from(board);
  b[to] = b[from];
  b[from] = 0;
  return b;
};

export const findKing = (board: ArrayLike<Piece>, side: Side) => Array.prototype.indexOf.call(board, pieceOf(side, KING)) as number;

export const isInCheck = (board: ArrayLike<Piece>, side: Side) => {
  const k = findKing(board, side);
  if (k < 0) return true;
  for (let i = 0; i < JANGGI_CELLS; i++) {
    const p = board[i];
    if (p && sideOf(p) !== side && pseudoMoves(board, i).includes(k)) return true;
  }
  return false;
};

/** from의 기물이 실제로 둘 수 있는 곳 (자기 궁을 장군에 두는 수 제외) */
export const legalMovesFrom = (board: ArrayLike<Piece>, from: number): number[] => {
  const side = sideOf(board[from]);
  if (!side) return [];
  return pseudoMoves(board, from).filter(to => !isInCheck(applyMove(board, from, to), side));
};

export const hasAnyLegalMove = (board: ArrayLike<Piece>, side: Side) => {
  for (let i = 0; i < JANGGI_CELLS; i++) {
    if (sideOf(board[i]) === side && legalMovesFrom(board, i).length) return true;
  }
  return false;
};

export const materialScore = (board: ArrayLike<Piece>, side: Side) => {
  let s = side === HAN ? HAN_BONUS : 0;
  for (let i = 0; i < JANGGI_CELLS; i++) if (sideOf(board[i]) === side) s += PIECE_SCORE[typeOf(board[i])];
  return s;
};

/** side가 잃은(상대에게 잡힌) 기물 목록 */
export const lostPieces = (board: ArrayLike<Piece>, side: Side): PieceType[] => {
  const left: Record<number, number> = {};
  for (let i = 0; i < JANGGI_CELLS; i++) if (sideOf(board[i]) === side) left[typeOf(board[i])] = (left[typeOf(board[i])] ?? 0) + 1;
  const out: PieceType[] = [];
  for (const t of [CHARIOT, CANNON, HORSE, ELEPHANT, GUARD, SOLDIER] as PieceType[]) {
    for (let n = PIECE_COUNT[t] - (left[t] ?? 0); n > 0; n--) out.push(t);
  }
  return out;
};

export const cellName = (idx: number) => `${(idx % JANGGI_COLS) + 1}${Math.floor(idx / JANGGI_COLS) + 1}`;

// ------------------------------ 타입 ------------------------------

export type JanggiStatus = "lobby" | "setup" | "playing" | "done";
export type JanggiEndReason = "checkmate" | "resign" | "timeout" | "left" | "stalemate" | "limit";

export type JanggiMember = { userId: number; nickname: string; wins: number };

export type JanggiRoomView = {
  id: number;
  name: string;
  hostId: number;
  status: JanggiStatus;
  board: Piece[];
  moveCount: number;
  lastMove: { from: number; to: number } | null;
  turn: Side;
  turnEndsAt: number;
  setupEndsAt: number;
  formationDone: Record<Side, boolean>; // 상차림을 골랐는지 (고르는 동안 무엇을 골랐는지는 숨긴다)
  formations: Record<Side, Formation | null>; // 상차림이 끝난 뒤에만 보인다
  inCheck: Side | null; // 지금 장군 받는 쪽
  seats: Record<Side, number | null>;
  members: JanggiMember[];
  winner: Side | null;
  endReason: JanggiEndReason | null;
  bet: number;
  betAgreed: number[];
  ready: number[]; // 준비 완료를 누른 대국자 userId
  starting: boolean;
  serverNow: number;
};

export type JanggiRoomSummary = {
  id: number;
  name: string;
  status: JanggiStatus;
  memberCount: number;
  hostNickname: string;
  cho: string | null;
  han: string | null;
  bet: number;
};

export type JanggiRankRow = {
  userId: number;
  nickname: string;
  wins: number;
  losses: number;
  draws: number;
  games: number;
  winRate: number;
};
