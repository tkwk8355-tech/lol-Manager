// =============================================================
// 길건너기: 서버/화면이 함께 쓰는 규칙 (가장 멀리 간 칸 수 랭킹)
// - 한 칸씩 뛰어 앞으로 간다. 줄은 잔디(나무) · 도로(차) · 강(통나무) · 철길(기차) 네 가지.
// - 1초에 30번(틱) 고정 간격으로 돈다. 차 · 통나무 · 기차 위치는 '시간의 함수'라 어디서 계산해도 같다.
// - 줄은 서버가 준 시드로 화면과 서버가 똑같이 만든다. 끝나면 화면이 [틱, 방향] 입력 기록을 보내고,
//   서버가 처음부터 다시 돌려 간 거리(칸 수)를 확인한다.
// - 결과가 엔진마다 달라지지 않게 정수 연산만 쓴다 (위치 단위: 한 칸 = SUB).
// =============================================================

export const COLS = 13; // 걸을 수 있는 칸 (가로)
export const SUB = 1000; // 한 칸 = 1000
export const WIDTH = COLS * SUB;
export const TICK_HZ = 30;
export const HOP_TICKS = 4; // 한 번 뛰고 나서 다음에 뛸 수 있을 때까지 (0.13초)
export const COUNTDOWN_MS = 2_100; // 3 · 2 · 1
export const MAX_TICKS = 30 * 60 * TICK_HZ; // 30분 넘는 기록은 받지 않는다
export const MAX_MOVES = 30_000;
export const START_COL = Math.floor(COLS / 2);

const PLAYER_HALF = 280; // 차에 닿는 판정 (가운데에서 좌우로)
const LOG_GRACE = 180; // 통나무 끝에 살짝 걸쳐도 산다
const EAGLE_BEHIND = 1600; // 화면 아래로 이만큼(1.6줄) 처지면 독수리가 잡아간다

/** 1 앞 · 2 오른쪽 · 3 뒤 · 4 왼쪽 */
export type Dir = 1 | 2 | 3 | 4;
export type DeathReason = "car" | "train" | "water" | "edge" | "eagle";

/** 한 줄에서 같은 간격으로 반복해 지나가는 것들 (차 · 통나무) */
export type Lane = { v: number; len: number; spacing: number; count: number; offset: number; kinds: number[] };
export type Rail = { cycle: number; offset: number; v: number; len: number };

export type Row =
  | { type: "grass"; trees: boolean[] }
  | { type: "road"; lane: Lane; truck: boolean }
  | { type: "river"; lane: Lane }
  | { type: "rail"; rail: Rail };

export type SimState = {
  seed: number;
  tick: number;
  row: number;
  px: number; // 가로 위치 (칸 가운데 = col * SUB + SUB / 2)
  lastHop: number;
  maxRow: number;
  cam: number; // 화면 아래쪽 기준 줄 × SUB (천천히 앞으로 밀려온다)
  started: boolean; // 처음 뛴 뒤부터 화면이 밀려온다
  dead: boolean;
  reason: DeathReason | null;
  rows: Row[];
  path: number[]; // 줄마다 '항상 지나갈 수 있는 칸' (잔디 나무가 길을 다 막지 않게)
  gen: { left: number; type: Row["type"] }; // 줄 종류 묶음 (같은 종류가 몇 줄 이어지나)
};

// ------------------------------ 난수 (정수만) ------------------------------

const mix = (a: number, b: number) => {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};
const rng = (seed: number) => {
  let s = seed | 0;
  return (n: number) => { // 0 ~ n-1
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};
/** 음수에서도 0 ~ m-1 */
export const mod = (a: number, m: number) => ((a % m) + m) % m;

// ------------------------------ 줄 만들기 ------------------------------

/** 0(쉬움) ~ 100(어려움) */
const level = (r: number) => Math.min(100, Math.floor(r / 2));

const makeLane = (r: (n: number) => number, opt: { vMin: number; vRand: number; lenMin: number; lenRand: number; gapMin: number; gapRand: number; kinds: number }): Lane => {
  const dir = r(2) === 0 ? 1 : -1;
  const v = (opt.vMin + r(opt.vRand + 1)) * dir;
  const len = opt.lenMin + r(opt.lenRand + 1);
  const spacing = len + opt.gapMin + r(opt.gapRand + 1);
  const count = Math.ceil((WIDTH + 2 * len + 3 * SUB) / spacing); // 화면 밖에서 돌아 들어오게
  const kinds = Array.from({ length: count }, () => r(opt.kinds));
  return { v, len, spacing, count, offset: r(spacing * count), kinds };
};

const makeRow = (s: SimState, index: number): Row => {
  const r = rng(mix(s.seed, index + 1));
  const lv = level(index);
  // 처음 세 줄은 안전한 잔디
  let type: Row["type"];
  if (index < 3) type = "grass";
  else {
    if (s.gen.left <= 0) {
      const prev = s.gen.type;
      if (prev !== "grass" && r(100) < 55) type = "grass";
      else {
        const roll = r(100);
        type = roll < 46 ? "road" : roll < 78 ? "river" : roll < 92 ? "rail" : "grass";
        if (type === prev && type !== "grass") type = type === "road" ? "river" : "road";
      }
      s.gen.type = type;
      s.gen.left = type === "grass" ? 1 + r(2)
        : type === "road" ? 1 + r(2 + Math.floor(lv / 34))
        : type === "river" ? 1 + r(2 + Math.floor(lv / 50))
        : 1;
    }
    type = s.gen.type;
    s.gen.left--;
  }

  // 길이 막히지 않게: 줄마다 '지나갈 칸'이 한 칸씩 좌우로 움직인다
  const prevPath = s.path[index - 1] ?? START_COL;
  const step = r(3) - 1;
  const path = Math.max(1, Math.min(COLS - 2, prevPath + step));
  s.path[index] = path;

  if (type === "grass") {
    const trees = Array.from({ length: COLS }, () => false);
    if (index >= 1) {
      const density = index < 3 ? 12 : 18 + Math.floor(lv / 8); // %
      for (let c = 0; c < COLS; c++) if (r(100) < density) trees[c] = true;
      // 이전 줄 지나갈 칸 ~ 이번 줄 지나갈 칸 사이는 비워 둔다
      for (let c = Math.min(prevPath, path); c <= Math.max(prevPath, path); c++) trees[c] = false;
      if (index < 3) trees[START_COL] = false;
    }
    return { type, trees };
  }
  if (type === "road") {
    const truck = r(100) < 30;
    const lane = truck
      ? makeLane(r, { vMin: 32 + Math.floor(lv * 0.35), vRand: 24, lenMin: 2000, lenRand: 700, gapMin: 2600 - lv * 6, gapRand: 2400, kinds: 3 })
      : makeLane(r, { vMin: 40 + Math.floor(lv * 0.55), vRand: 40, lenMin: 1050, lenRand: 300, gapMin: 2300 - lv * 6, gapRand: 2600, kinds: 5 });
    return { type, lane, truck };
  }
  if (type === "river") {
    const lane = makeLane(r, { vMin: 18 + Math.floor(lv * 0.2), vRand: 22, lenMin: 2300 - lv * 5, lenRand: 1500, gapMin: 1100 + lv * 4, gapRand: 1300, kinds: 1 });
    // 강이 이어지면 방향을 번갈아 (위아래로 갈아타기 쉽게)
    const prev = s.rows[index - 1];
    if (prev?.type === "river" && Math.sign(prev.lane.v) === Math.sign(lane.v)) lane.v = -lane.v;
    return { type, lane };
  }
  const dir = r(2) === 0 ? 1 : -1;
  return { type: "rail", rail: { cycle: 150 + r(150) - Math.floor(lv / 2), offset: r(300), v: 560 * dir, len: 18_000 } };
};

/** index 줄까지 만들어 둔다 (차례대로 만들어야 '지나갈 칸'이 이어진다) */
export const rowAt = (s: SimState, index: number): Row => {
  while (s.rows.length <= index) s.rows.push(makeRow(s, s.rows.length));
  return s.rows[index];
};

// ------------------------------ 움직이는 것들 위치 ------------------------------

/** t 틱일 때 이 줄의 물건들 [왼쪽 끝, 오른쪽 끝, 종류] */
export const laneObjects = (lane: Lane, t: number): [number, number, number][] => {
  const period = lane.spacing * lane.count;
  const margin = Math.floor((period - WIDTH) / 2);
  const out: [number, number, number][] = [];
  for (let i = 0; i < lane.count; i++) {
    const left = mod(lane.offset + i * lane.spacing + lane.v * t, period) - margin;
    out.push([left, left + lane.len, lane.kinds[i]]);
  }
  return out;
};

const RAIL_WARN = 48; // 기차 오기 1.6초 전부터 경고등

export const railState = (rail: Rail, t: number): { train: [number, number] | null; warn: boolean } => {
  const speed = Math.abs(rail.v);
  const pass = Math.ceil((WIDTH + rail.len + 4 * SUB) / speed);
  const phase = mod(t + rail.offset, rail.cycle + pass);
  if (phase < rail.cycle) return { train: null, warn: rail.cycle - phase <= RAIL_WARN };
  const k = phase - rail.cycle;
  const left = rail.v > 0 ? -rail.len - 2 * SUB + speed * k : WIDTH + 2 * SUB - speed * k;
  return { train: [left, left + rail.len], warn: true };
};

// ------------------------------ 진행 ------------------------------

export const createSim = (seed: number): SimState => {
  const s: SimState = {
    seed: seed | 0, tick: 0, row: 0, px: START_COL * SUB + SUB / 2, lastHop: -HOP_TICKS, maxRow: 0,
    cam: 0, started: false, dead: false, reason: null, rows: [], path: [],
    gen: { left: 0, type: "grass" },
  };
  rowAt(s, 20);
  return s;
};

export const canHop = (s: SimState) => !s.dead && s.tick - s.lastHop >= HOP_TICKS;
const colOf = (px: number) => Math.max(0, Math.min(COLS - 1, Math.floor(px / SUB)));

/** 뛸 수 있으면 뛰고 true (나무 · 판 끝 · 맨 뒤 줄 밖으로는 못 감) */
const tryHop = (s: SimState, dir: Dir): boolean => {
  if (!canHop(s)) return false;
  const targetRow = dir === 1 ? s.row + 1 : dir === 3 ? s.row - 1 : s.row;
  if (targetRow < 0) return false;
  const target = rowAt(s, targetRow);
  let px = s.px;
  if (target.type === "river") {
    if (dir === 2) px += SUB; else if (dir === 4) px -= SUB;
    if (px < 0 || px >= WIDTH) return false;
  } else {
    let col = colOf(px);
    if (dir === 2) col++; else if (dir === 4) col--;
    if (col < 0 || col >= COLS) return false;
    if (target.type === "grass" && target.trees[col]) return false;
    px = col * SUB + SUB / 2;
  }
  s.row = targetRow;
  s.px = px;
  s.lastHop = s.tick;
  s.started = true;
  if (s.row > s.maxRow) s.maxRow = s.row;
  rowAt(s, s.row + 20);
  return true;
};

const die = (s: SimState, reason: DeathReason) => { s.dead = true; s.reason = reason; };

/** 한 틱 진행. 입력(dir)이 받아들여졌으면 true — 화면은 받아들여진 입력만 기록한다 */
export const stepSim = (s: SimState, dir: Dir | 0): boolean => {
  if (s.dead) return false;
  const t = s.tick;
  // 1) 통나무에 타고 있으면 같이 떠내려간다
  const cur = rowAt(s, s.row);
  if (cur.type === "river" && s.tick - s.lastHop >= 1) s.px += cur.lane.v;
  // 2) 뛰기
  const hopped = dir !== 0 && tryHop(s, dir);
  // 3) 화면 밀려오기: 처음 뛴 뒤부터 천천히, 앞서 나가면 따라잡는다
  if (s.started) {
    s.cam += Math.min(34, 11 + Math.floor(s.maxRow / 12));
    const target = s.row * SUB - 3 * SUB;
    if (s.cam < target) s.cam += Math.ceil((target - s.cam) / 10);
  }
  // 4) 판정 (다음 틱 위치 기준)
  const T = t + 1;
  const row = rowAt(s, s.row);
  if (row.type === "road") {
    for (const [l, r] of laneObjects(row.lane, T)) if (s.px + PLAYER_HALF > l && s.px - PLAYER_HALF < r) { die(s, "car"); break; }
  } else if (row.type === "rail") {
    const { train } = railState(row.rail, T);
    if (train && s.px + PLAYER_HALF > train[0] && s.px - PLAYER_HALF < train[1]) die(s, "train");
  } else if (row.type === "river") {
    if (s.px < 0 || s.px >= WIDTH) die(s, "edge");
    else if (!laneObjects(row.lane, T).some(([l, r]) => s.px >= l - LOG_GRACE && s.px <= r + LOG_GRACE)) die(s, "water");
  }
  if (!s.dead && s.row * SUB < s.cam - EAGLE_BEHIND) die(s, "eagle");
  s.tick++;
  return hopped;
};

// ------------------------------ 입력 기록 · 서버 확인 ------------------------------

/** [틱, 방향] — 받아들여진 뛰기만 */
export type Moves = [number, Dir][];

/**
 * 서버 확인용: 시드와 입력 기록으로 처음부터 다시 돌린다. endTick 바로 그때 죽어야 정상 기록.
 * 맞으면 { distance, ticks }, 이상하면 null.
 */
export const replay = (seed: number, moves: unknown, endTick: unknown): { distance: number; ticks: number } | null => {
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) return null;
  if (!Number.isInteger(endTick) || (endTick as number) < 1 || (endTick as number) > MAX_TICKS) return null;
  const end = endTick as number;
  let prev = -1;
  for (const m of moves) {
    if (!Array.isArray(m) || m.length !== 2) return null;
    const [t, d] = m as [unknown, unknown];
    if (!Number.isInteger(t) || (t as number) <= prev || (t as number) >= end) return null;
    if (d !== 1 && d !== 2 && d !== 3 && d !== 4) return null;
    prev = t as number;
  }
  const s = createSim(seed);
  let i = 0;
  while (s.tick < end) {
    if (s.dead) return null;
    const m = moves[i] as [number, Dir] | undefined;
    let dir: Dir | 0 = 0;
    if (m && m[0] === s.tick) { dir = m[1]; i++; }
    const ok = stepSim(s, dir);
    if (dir !== 0 && !ok) return null; // 화면은 받아들여진 뛰기만 보낸다
  }
  if (!s.dead || i !== moves.length) return null;
  return { distance: s.maxRow, ticks: s.tick };
};

export const DEATH_TEXT: Record<DeathReason, string> = {
  car: "차에 치였어요",
  train: "기차에 치였어요",
  water: "강에 빠졌어요",
  edge: "통나무에 실려 떠내려갔어요",
  eagle: "너무 꾸물거려서 독수리가 잡아갔어요",
};
