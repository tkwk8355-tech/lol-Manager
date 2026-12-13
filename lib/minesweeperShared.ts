// =============================================================
// 지뢰찾기 (중급 16×16 · 지뢰 40개): 서버/화면이 함께 쓰는 규칙
// - 지뢰 위치는 서버만 안다. 화면은 칸을 열 때마다 서버에 물어보고, 서버가 열린 칸(숫자)을 돌려준다.
//   (사천성처럼 시드를 화면에 주면 개발자도구로 지뢰가 다 보여서 이렇게 한다)
// - 첫 클릭한 칸과 그 주변 8칸에는 지뢰를 두지 않는다 → 첫 클릭은 항상 빈 칸(0)이 열린다.
// - 시간은 첫 클릭부터 마지막 칸을 연 순간까지. 화면이 잰 값을 서버가 잰 값과 맞춰 본다.
// =============================================================

export const MINE_COLS = 16;
export const MINE_ROWS = 16;
export const MINE_COUNT = 40;
export const MINE_CELLS = MINE_COLS * MINE_ROWS;
export const MINE_SAFE_CELLS = MINE_CELLS - MINE_COUNT;
/** 한 번에 열 수 있는 칸 수 (숫자 칸 누르기 = 주변 최대 8칸) */
export const MINE_MAX_OPEN_PER_REQUEST = 8;

/** 열린 칸: [칸 번호, 주변 지뢰 수] */
export type MineOpened = [number, number];

export const mineNeighbors = (i: number): number[] => {
  const r = Math.floor(i / MINE_COLS), c = i % MINE_COLS;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < MINE_ROWS && cc >= 0 && cc < MINE_COLS) out.push(rr * MINE_COLS + cc);
    }
  }
  return out;
};

export const isMineCell = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < MINE_CELLS;

/** 지뢰 배치 (서버에서만 부른다). safe 칸과 그 주변은 비워 둔다. */
export const placeMines = (safe: number, random: () => number = Math.random): boolean[] => {
  const banned = new Set([safe, ...mineNeighbors(safe)]);
  const pool: number[] = [];
  for (let i = 0; i < MINE_CELLS; i++) if (!banned.has(i)) pool.push(i);
  for (let k = 0; k < MINE_COUNT; k++) {
    const j = k + Math.floor(random() * (pool.length - k));
    [pool[k], pool[j]] = [pool[j], pool[k]];
  }
  const mines = Array<boolean>(MINE_CELLS).fill(false);
  for (let k = 0; k < MINE_COUNT; k++) mines[pool[k]] = true;
  return mines;
};

export const countAround = (mines: readonly boolean[], i: number) =>
  mineNeighbors(i).reduce((n, j) => n + (mines[j] ? 1 : 0), 0);

/**
 * start 칸을 연다 (0이면 주변으로 번진다). opened를 직접 바꾸고 새로 열린 칸만 돌려준다.
 * start가 지뢰면 null.
 */
export const floodOpen = (mines: readonly boolean[], opened: boolean[], start: number): MineOpened[] | null => {
  if (mines[start]) return null;
  const out: MineOpened[] = [];
  const stack = [start];
  while (stack.length) {
    const i = stack.pop()!;
    if (opened[i]) continue;
    opened[i] = true;
    const n = countAround(mines, i);
    out.push([i, n]);
    if (n === 0) for (const j of mineNeighbors(i)) if (!opened[j] && !mines[j]) stack.push(j);
  }
  return out;
};
