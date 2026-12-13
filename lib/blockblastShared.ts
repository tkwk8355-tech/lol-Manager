// =============================================================
// 블록블라스트: 서버 · 화면이 함께 쓰는 규칙 (점수 랭킹)
// - 8 × 8 판. 아래에 블록 3개가 나오고, 원하는 순서로 판에 놓는다 (돌리기 없음). 3개를 다 놓으면 새로 3개.
// - 가로줄이나 세로줄이 꽉 차면 사라진다 (가로 · 세로 동시에도).
// - 점수: 놓은 칸 수만큼 + 줄을 지우면 10 · 30 · 60 · 100 …(한 번에 지운 줄 수 n → 10 × n(n+1)/2) × 콤보
//   콤보: 줄을 지운 뒤 COMBO_KEEP번 안에 또 지우면 콤보 +1 (×2, ×3 …), 그 안에 못 지우면 콤보가 끊긴다.
//   판을 완전히 비우면 PERFECT_BONUS.
// - 남은 블록을 하나도 놓을 수 없으면 게임 오버. 시간 제한 없음.
// - 나오는 블록은 시드로 정해진다 (n번째 블록 = mix(seed, n)). 서버는 [칸 번호, x, y] 놓기 기록을
//   처음부터 다시 돌려서 점수를 확인한다. 정수 연산만 써서 어디서 돌려도 결과가 같다.
// =============================================================

export const BB_SIZE = 8;
export const BB_CELLS = BB_SIZE * BB_SIZE;
export const TRAY = 3;
export const COMBO_KEEP = 3; // 줄을 지운 뒤 이만큼 놓는 동안 또 지우면 콤보가 이어진다
export const PERFECT_BONUS = 300;
export const MAX_MOVES = 6_000;
export const MIN_MS_PER_MOVE = 120; // 서버 확인: 한 수에 최소 이만큼은 걸린다고 본다 (자동 입력 방지)

/** 한 번에 지운 줄 수 → 기본 점수 (1줄 10, 2줄 30, 3줄 60, 4줄 100 …) */
export const linePoints = (lines: number) => (10 * lines * (lines + 1)) / 2;

export const BB_COLORS = ["", "#ff5b5b", "#ffa23d", "#ffd84a", "#58d36b", "#3cc8e8", "#4d7cff", "#a46bff", "#ff6bc1"] as const;

type Shape = { cells: [number, number][]; color: number; weight: number };

const rot = (cells: [number, number][]): [number, number][] => {
  const r = cells.map(([x, y]) => [-y, x] as [number, number]);
  const mx = Math.min(...r.map(c => c[0])), my = Math.min(...r.map(c => c[1]));
  return r.map(([x, y]) => [x - mx, y - my] as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
const turns = (cells: [number, number][], n: number) => {
  const out: [number, number][][] = [];
  let c = cells;
  for (let i = 0; i < n; i++) { out.push(c); c = rot(c); }
  return out;
};
const line = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [i, 0] as [number, number]);
const rect = (w: number, h: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push([x, y]);
  return out;
};

// 모양 목록 (돌린 모양은 따로 한 개씩). weight = 나올 확률 비율 — 작은 블록이 조금 더 자주
const SHAPES: Shape[] = [
  { cells: [[0, 0]], color: 6, weight: 3 },
  ...turns(line(2), 2).map(c => ({ cells: c, color: 5, weight: 4 })),
  ...turns(line(3), 2).map(c => ({ cells: c, color: 4, weight: 4 })),
  ...turns(line(4), 2).map(c => ({ cells: c, color: 2, weight: 3 })),
  ...turns(line(5), 2).map(c => ({ cells: c, color: 1, weight: 2 })),
  { cells: rect(2, 2), color: 3, weight: 6 },
  { cells: rect(3, 3), color: 7, weight: 2 },
  { cells: rect(3, 2), color: 8, weight: 2 },
  { cells: rect(2, 3), color: 8, weight: 2 },
  ...turns([[0, 0], [0, 1], [1, 1]], 4).map(c => ({ cells: c, color: 4, weight: 3 })), // 작은 ㄴ
  ...turns([[0, 0], [0, 1], [0, 2], [1, 2]], 4).map(c => ({ cells: c, color: 2, weight: 2 })), // L
  ...turns([[1, 0], [1, 1], [1, 2], [0, 2]], 4).map(c => ({ cells: c, color: 6, weight: 2 })), // J
  ...turns([[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]], 4).map(c => ({ cells: c, color: 5, weight: 1 })), // 큰 ㄴ
  ...turns([[0, 0], [1, 0], [2, 0], [1, 1]], 4).map(c => ({ cells: c, color: 7, weight: 2 })), // T
  ...turns([[1, 0], [2, 0], [0, 1], [1, 1]], 2).map(c => ({ cells: c, color: 1, weight: 2 })), // S
  ...turns([[0, 0], [1, 0], [1, 1], [2, 1]], 2).map(c => ({ cells: c, color: 3, weight: 2 })), // Z
];

export const BB_PIECES = SHAPES.map((s, id) => {
  const w = Math.max(...s.cells.map(c => c[0])) + 1;
  const h = Math.max(...s.cells.map(c => c[1])) + 1;
  return { id, cells: s.cells, color: s.color, w, h };
});
export type BbPiece = (typeof BB_PIECES)[number];
const TOTAL_WEIGHT = SHAPES.reduce((n, s) => n + s.weight, 0);

// ------------------------------ 난수 (정수만) ------------------------------

const mix = (a: number, b: number) => {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** n번째로 나오는 블록 번호 */
export const pieceAt = (seed: number, n: number) => {
  let r = mix(seed, n + 11) % TOTAL_WEIGHT;
  for (let i = 0; i < SHAPES.length; i++) {
    r -= SHAPES[i].weight;
    if (r < 0) return i;
  }
  return 0;
};

// ------------------------------ 판 ------------------------------

export type BbState = {
  seed: number;
  board: number[]; // 0 = 빈칸, 1~8 = 색
  tray: (number | null)[]; // 놓을 블록 번호 (놓으면 null)
  dealt: number; // 지금까지 나온 블록 수
  score: number;
  combo: number; // 지금 콤보 (0 = 없음)
  sinceClear: number; // 마지막으로 줄을 지운 뒤 놓은 수
  moves: number;
  lines: number; // 지운 줄 합계
  over: boolean;
};

export type BbMoveResult = {
  rows: number[];
  cols: number[];
  gained: number; // 이번 수로 얻은 점수 (칸 + 줄 + 퍼펙트)
  lineScore: number;
  combo: number;
  perfect: boolean;
  dealtNew: boolean;
};

const deal = (s: BbState) => {
  s.tray = Array.from({ length: TRAY }, (_, i) => pieceAt(s.seed, s.dealt + i));
  s.dealt += TRAY;
};

export const createBb = (seed: number): BbState => {
  const s: BbState = {
    seed: seed | 0, board: Array.from({ length: BB_CELLS }, () => 0), tray: [], dealt: 0,
    score: 0, combo: 0, sinceClear: COMBO_KEEP, moves: 0, lines: 0, over: false,
  };
  deal(s);
  return s;
};

export const canPlace = (board: readonly number[], pieceId: number, x: number, y: number) => {
  const p = BB_PIECES[pieceId];
  if (!p || !Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x + p.w > BB_SIZE || y + p.h > BB_SIZE) return false;
  return p.cells.every(([cx, cy]) => board[(y + cy) * BB_SIZE + x + cx] === 0);
};

export const fitsAnywhere = (board: readonly number[], pieceId: number) => {
  const p = BB_PIECES[pieceId];
  for (let y = 0; y + p.h <= BB_SIZE; y++) for (let x = 0; x + p.w <= BB_SIZE; x++) if (canPlace(board, pieceId, x, y)) return true;
  return false;
};

/** 놓으면 꽉 차서 지워질 가로줄 · 세로줄 (미리보기용) */
export const linesIfPlaced = (board: readonly number[], pieceId: number, x: number, y: number) => {
  const b = board.slice();
  for (const [cx, cy] of BB_PIECES[pieceId].cells) b[(y + cy) * BB_SIZE + x + cx] = 1;
  return fullLines(b);
};

const fullLines = (b: readonly number[]) => {
  const rows: number[] = [], cols: number[] = [];
  for (let i = 0; i < BB_SIZE; i++) {
    let r = true, c = true;
    for (let j = 0; j < BB_SIZE; j++) {
      if (!b[i * BB_SIZE + j]) r = false;
      if (!b[j * BB_SIZE + i]) c = false;
    }
    if (r) rows.push(i);
    if (c) cols.push(i);
  }
  return { rows, cols };
};

const checkOver = (s: BbState) => {
  s.over = s.tray.every(id => id === null || !fitsAnywhere(s.board, id));
};

/** 블록 놓기. 못 놓으면 null (상태는 그대로). 놓으면 s를 바꾸고 결과를 돌려준다 */
export const placeBb = (s: BbState, slot: number, x: number, y: number): BbMoveResult | null => {
  if (s.over || !Number.isInteger(slot) || slot < 0 || slot >= TRAY) return null;
  const id = s.tray[slot];
  if (id === null || id === undefined || !canPlace(s.board, id, x, y)) return null;
  const p = BB_PIECES[id];
  for (const [cx, cy] of p.cells) s.board[(y + cy) * BB_SIZE + x + cx] = p.color;
  s.tray[slot] = null;
  s.moves++;
  let gained = p.cells.length;

  const { rows, cols } = fullLines(s.board);
  const n = rows.length + cols.length;
  let lineScore = 0;
  let perfect = false;
  if (n > 0) {
    s.combo = s.combo > 0 && s.sinceClear < COMBO_KEEP ? s.combo + 1 : 1;
    s.sinceClear = 0;
    for (const r of rows) for (let i = 0; i < BB_SIZE; i++) s.board[r * BB_SIZE + i] = 0;
    for (const c of cols) for (let i = 0; i < BB_SIZE; i++) s.board[i * BB_SIZE + c] = 0;
    lineScore = linePoints(n) * s.combo;
    s.lines += n;
    perfect = s.board.every(v => v === 0);
    gained += lineScore + (perfect ? PERFECT_BONUS : 0);
  } else {
    s.sinceClear++;
    if (s.sinceClear >= COMBO_KEEP) s.combo = 0;
  }
  s.score += gained;

  let dealtNew = false;
  if (s.tray.every(t => t === null)) { deal(s); dealtNew = true; }
  checkOver(s);
  return { rows, cols, gained, lineScore, combo: s.combo, perfect, dealtNew };
};

export type BbMove = [slot: number, x: number, y: number];

/** 서버 확인: 시드 + 놓기 기록을 처음부터 다시 돌린다. 게임 오버까지 가야 인정. 이상하면 null */
export const replayBb = (seed: number, moves: unknown): { score: number; moves: number; lines: number } | null => {
  if (!Array.isArray(moves) || moves.length === 0 || moves.length > MAX_MOVES) return null;
  const s = createBb(seed);
  for (const m of moves) {
    if (!Array.isArray(m) || m.length !== 3) return null;
    const [slot, x, y] = m as unknown[];
    if (typeof slot !== "number" || typeof x !== "number" || typeof y !== "number") return null;
    if (!placeBb(s, slot, x, y)) return null;
  }
  if (!s.over) return null;
  return { score: s.score, moves: s.moves, lines: s.lines };
};
