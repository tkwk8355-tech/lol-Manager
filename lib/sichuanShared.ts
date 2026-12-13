// =============================================================
// 사천성: 서버/화면이 함께 쓰는 규칙
// - 같은 그림 두 개를 '꺾임 2번 이하'의 빈 길로 이을 수 있으면 없앤다. 길은 판 바깥 한 줄도 지나갈 수 있다.
// - 1단계(4×4)부터 8단계(12×7)까지 이어서 깨는 시간을 잰다.
// - 판은 서버가 준 시드로 화면과 서버가 똑같이 만든다. 더 이을 짝이 없으면 같은 규칙으로 자동으로 섞는다.
//   끝나면 화면이 없앤 순서(moves)를 보내고, 서버가 처음부터 다시 따라가 맞는지 확인한다.
// - 난수는 정수 연산만 쓴다 (브라우저 · 서버 결과가 같아야 해서)
// =============================================================

// 패 그림: 귀여운 동물 이모지 33종 (흰 패 가운데에 크게). 그림 파일 없이 글자로 그린다.
// 같은 그림 두 장이 짝이라 서로 헷갈리지 않는 동물로 골랐다. 순서를 바꾸면 같은 시드의 판 모양이 달라진다.
export const SICHUAN_TILES: readonly { emoji: string; name: string }[] = [
  { emoji: "🐶", name: "강아지" },
  { emoji: "🐱", name: "고양이" },
  { emoji: "🐭", name: "쥐" },
  { emoji: "🐹", name: "햄스터" },
  { emoji: "🐰", name: "토끼" },
  { emoji: "🦊", name: "여우" },
  { emoji: "🐻", name: "곰" },
  { emoji: "🐼", name: "판다" },
  { emoji: "🐨", name: "코알라" },
  { emoji: "🐯", name: "호랑이" },
  { emoji: "🦁", name: "사자" },
  { emoji: "🐮", name: "소" },
  { emoji: "🐷", name: "돼지" },
  { emoji: "🐸", name: "개구리" },
  { emoji: "🐵", name: "원숭이" },
  { emoji: "🐔", name: "닭" },
  { emoji: "🐧", name: "펭귄" },
  { emoji: "🐤", name: "병아리" },
  { emoji: "🦉", name: "부엉이" },
  { emoji: "🐺", name: "늑대" },
  { emoji: "🦄", name: "유니콘" },
  { emoji: "🐝", name: "꿀벌" },
  { emoji: "🦋", name: "나비" },
  { emoji: "🐞", name: "무당벌레" },
  { emoji: "🐢", name: "거북이" },
  { emoji: "🐙", name: "문어" },
  { emoji: "🐳", name: "고래" },
  { emoji: "🐬", name: "돌고래" },
  { emoji: "🦀", name: "게" },
  { emoji: "🦔", name: "고슴도치" },
  { emoji: "🦒", name: "기린" },
  { emoji: "🐘", name: "코끼리" },
  { emoji: "🦦", name: "수달" },
];

export const SICHUAN_COUNTDOWN_MS = 2_100; // 3 · 2 · 1 (0.7초씩)

/** 단계별 판 크기와 그림 종류 수 (종류마다 보통 4장) */
export const SICHUAN_STAGES: readonly { cols: number; rows: number; kinds: number }[] = [
  { cols: 4, rows: 4, kinds: 4 },
  { cols: 6, rows: 4, kinds: 6 },
  { cols: 6, rows: 5, kinds: 8 },
  { cols: 8, rows: 5, kinds: 10 },
  { cols: 8, rows: 6, kinds: 12 },
  { cols: 10, rows: 6, kinds: 15 },
  { cols: 10, rows: 7, kinds: 18 },
  { cols: 12, rows: 7, kinds: 21 },
];
export const SICHUAN_STAGE_COUNT = SICHUAN_STAGES.length;
export const SICHUAN_TOTAL_PAIRS = SICHUAN_STAGES.reduce((s, st) => s + (st.cols * st.rows) / 2, 0);

/** 빈칸 = -1, 나머지는 SICHUAN_TILES 번호 */
export type SichuanBoard = number[];
/** [칸 번호, 칸 번호] */
export type SichuanMove = [number, number];
/** 길: 판 바깥 한 줄을 포함한 좌표 (x: -1 ~ cols, y: -1 ~ rows) */
export type PathPoint = { x: number; y: number };

// ------------------------------ 난수 ------------------------------

const mix = (a: number, b: number) => {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) | 0;
};

const rng = (seed: number) => {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0; // 0 ~ 2^32-1 정수
  };
};
const pick = (r: () => number, n: number) => r() % n;

const shuffleInPlace = <T,>(arr: T[], r: () => number) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = pick(r, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// ------------------------------ 길 찾기 ------------------------------

/** 판 안 칸이면 그 값, 판 바깥 한 줄은 빈칸(-1), 그보다 바깥은 막힘(null) */
const cellAt = (board: SichuanBoard, cols: number, rows: number, x: number, y: number) => {
  if (x < -1 || y < -1 || x > cols || y > rows) return null;
  if (x === -1 || y === -1 || x === cols || y === rows) return -1;
  return board[y * cols + x];
};

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** p에서 네 방향으로 빈칸을 따라 쭉 가며 닿는 칸들 (p 제외) */
const ray = (board: SichuanBoard, cols: number, rows: number, p: PathPoint) => {
  const out: PathPoint[] = [];
  for (const [dx, dy] of DIRS) {
    let x = p.x + dx, y = p.y + dy;
    while (cellAt(board, cols, rows, x, y) === -1) { out.push({ x, y }); x += dx; y += dy; }
  }
  return out;
};

/** 두 점이 같은 줄에 있고 사이(양 끝 제외)가 모두 비었는지 */
const clearBetween = (board: SichuanBoard, cols: number, rows: number, a: PathPoint, b: PathPoint) => {
  if (a.x !== b.x && a.y !== b.y) return false;
  const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  let x = a.x + dx, y = a.y + dy;
  while (x !== b.x || y !== b.y) {
    if (cellAt(board, cols, rows, x, y) !== -1) return false;
    x += dx; y += dy;
  }
  return true;
};

const pathLen = (pts: PathPoint[]) => pts.reduce((s, p, i) => (i ? s + Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) : 0), 0);

/** a, b(칸 번호)를 꺾임 2번 이하로 이을 수 있으면 가장 짧은 길, 아니면 null */
export const findPath = (board: SichuanBoard, cols: number, rows: number, a: number, b: number): PathPoint[] | null => {
  if (a === b || board[a] < 0 || board[a] !== board[b]) return null;
  const A = { x: a % cols, y: Math.floor(a / cols) };
  const Bp = { x: b % cols, y: Math.floor(b / cols) };
  // 0번 꺾임
  if (clearBetween(board, cols, rows, A, Bp)) return [A, Bp];
  const ra = ray(board, cols, rows, A);
  const rb = ray(board, cols, rows, Bp);
  // 1번 꺾임: A에서 쭉 간 칸 c에서 B로 곧장
  let best: PathPoint[] | null = null;
  const consider = (pts: PathPoint[]) => { if (!best || pathLen(pts) < pathLen(best)) best = pts; };
  for (const c of ra) if ((c.x === Bp.x || c.y === Bp.y) && clearBetween(board, cols, rows, c, Bp)) consider([A, c, Bp]);
  if (best) return best;
  // 2번 꺾임: A에서 쭉 간 칸 c1 → B에서 쭉 간 칸 c2 (c1-c2 직선이 비어 있음)
  for (const c1 of ra) {
    for (const c2 of rb) {
      if ((c1.x === c2.x || c1.y === c2.y) && (c1.x !== c2.x || c1.y !== c2.y) && clearBetween(board, cols, rows, c1, c2)) {
        consider([A, c1, c2, Bp]);
      }
    }
  }
  return best;
};

/** 지금 이을 수 있는 짝 하나 (없으면 null) */
export const findAnyMove = (board: SichuanBoard, cols: number, rows: number, r?: () => number): SichuanMove | null => {
  const byKind = new Map<number, number[]>();
  board.forEach((v, i) => { if (v >= 0) { const l = byKind.get(v); if (l) l.push(i); else byKind.set(v, [i]); } });
  const kinds = [...byKind.keys()];
  if (r) shuffleInPlace(kinds, r);
  for (const k of kinds) {
    const list = byKind.get(k)!;
    const order = r ? shuffleInPlace(list.slice(), r) : list;
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      if (findPath(board, cols, rows, order[i], order[j])) return [order[i], order[j]];
    }
  }
  return null;
};

/** 아무 짝이나 계속 없애서 다 없어지면 true (풀 수 있는 판인지 대략 확인) */
const greedySolvable = (start: SichuanBoard, cols: number, rows: number, seed: number) => {
  const board = start.slice();
  const r = rng(seed);
  let left = board.filter(v => v >= 0).length;
  while (left > 0) {
    const m = findAnyMove(board, cols, rows, r);
    if (!m) return false;
    board[m[0]] = -1; board[m[1]] = -1;
    left -= 2;
  }
  return true;
};

// ------------------------------ 판 만들기 · 섞기 ------------------------------

export const stageSeed = (seed: number, stage: number) => mix(seed, stage * 7919 + 17);

/** stage(0부터)번째 판 */
export const makeSichuanStage = (seed: number, stage: number): SichuanBoard => {
  const { cols, rows, kinds } = SICHUAN_STAGES[stage];
  const base = stageSeed(seed, stage);
  const r = rng(base);
  const pool = shuffleInPlace(SICHUAN_TILES.map((_, i) => i), r).slice(0, kinds);
  const tiles: number[] = [];
  for (let p = 0; p < (cols * rows) / 2; p++) tiles.push(pool[p % kinds], pool[p % kinds]);
  let board = tiles;
  for (let attempt = 0; attempt < 60; attempt++) {
    board = shuffleInPlace(tiles.slice(), r);
    if (greedySolvable(board, cols, rows, mix(base, attempt + 101))) break;
  }
  return board;
};

/** 막혔을 때 k번째 섞기: 남은 패를 남은 자리 안에서 다시 놓는다 (풀 수 있게 될 때까지) */
export const shuffleSichuan = (board: SichuanBoard, seed: number, stage: number, k: number): SichuanBoard => {
  const { cols, rows } = SICHUAN_STAGES[stage];
  const base = mix(stageSeed(seed, stage), 50_000 + k);
  const r = rng(base);
  const spots: number[] = [];
  const values: number[] = [];
  board.forEach((v, i) => { if (v >= 0) { spots.push(i); values.push(v); } });
  let out = board.slice();
  for (let attempt = 0; attempt < 60; attempt++) {
    shuffleInPlace(values, r);
    out = board.slice();
    spots.forEach((s, i) => { out[s] = values[i]; });
    if (greedySolvable(out, cols, rows, mix(base, attempt + 7))) break;
  }
  return out;
};

/** 한 쌍을 없앤 뒤의 판. 남은 패가 있는데 이을 짝이 없으면 자동으로 섞는다. */
export const applySichuanMove = (
  board: SichuanBoard, seed: number, stage: number, shuffles: number, move: SichuanMove,
): { board: SichuanBoard; shuffles: number; path: PathPoint[]; shuffled: boolean } | null => {
  const { cols, rows } = SICHUAN_STAGES[stage];
  const [a, b] = move;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= board.length || b >= board.length) return null;
  const path = findPath(board, cols, rows, a, b);
  if (!path) return null;
  let next = board.slice();
  next[a] = -1; next[b] = -1;
  let shuffled = false;
  if (next.some(v => v >= 0) && !findAnyMove(next, cols, rows)) {
    next = shuffleSichuan(next, seed, stage, shuffles);
    shuffles++;
    shuffled = true;
  }
  return { board: next, shuffles, path, shuffled };
};

/**
 * 서버 확인용: 8단계 전부 순서대로 따라가서 모두 비워졌는지.
 * 맞으면 { moves, shuffles }, 하나라도 규칙에 안 맞으면 null
 */
export const replaySichuan = (seed: number, stages: unknown): { moves: number; shuffles: number } | null => {
  if (!Array.isArray(stages) || stages.length !== SICHUAN_STAGE_COUNT) return null;
  let moves = 0, shuffles = 0;
  for (let s = 0; s < SICHUAN_STAGE_COUNT; s++) {
    const list = stages[s];
    const { cols, rows } = SICHUAN_STAGES[s];
    if (!Array.isArray(list) || list.length !== (cols * rows) / 2) return null;
    let board = makeSichuanStage(seed, s);
    let stageShuffles = 0;
    for (const m of list) {
      if (!Array.isArray(m) || m.length !== 2) return null;
      const res = applySichuanMove(board, seed, s, stageShuffles, [m[0], m[1]]);
      if (!res) return null;
      board = res.board;
      stageShuffles = res.shuffles;
    }
    if (board.some(v => v >= 0)) return null;
    moves += list.length;
    shuffles += stageShuffles;
  }
  return { moves, shuffles };
};
