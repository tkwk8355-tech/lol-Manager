// =============================================================
// 죽림고수: 서버/화면이 함께 쓰는 시뮬레이션
// - 대나무숲 한가운데서 사방으로 날아오는 화살을 피하며 오래 버티는 게임. 화살촉에 닿으면 끝.
// - 1초에 60번(틱) 고정 간격으로 돌아간다. 같은 시드 + 같은 입력이면 어디서 돌려도 결과가 똑같다.
//   그래서 서버는 화면이 보낸 입력 기록을 그대로 다시 돌려서 기록(버틴 틱 수)을 확인한다.
// - 결과가 엔진마다 달라지지 않게 + − × ÷ · sqrt만 쓴다 (sin/cos 같은 근사 함수는 안 씀).
// =============================================================

export const ARENA = 640; // 정사각형 판 (px)
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const PLAYER_R = 7; // 화살촉 판정 반지름
export const PLAYER_SPEED = 190; // px/s
export const COUNTDOWN_MS = 2_100; // 3 · 2 · 1
export const MAX_TICKS = 10 * 60 * TICK_HZ; // 10분 넘게 버티는 기록은 받지 않는다
export const ARROW_LEN = 38; // 그릴 때 화살 길이 (판정은 화살촉만)

/** 입력: 0 = 가만히, 1~8 = 위부터 시계방향 8방향 */
export type Input = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
const D = 0.7071067811865476; // √2 / 2
export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0, -1], [D, -D], [1, 0], [D, D], [0, 1], [-D, D], [-1, 0], [-D, -D],
];

export type Arrow = { x: number; y: number; vx: number; vy: number; born: number; kind: ArrowKind };
export type ArrowKind = "aim" | "fan" | "wall" | "rain";

export type SimState = {
  tick: number;
  px: number;
  py: number;
  arrows: Arrow[];
  nextSpawn: number;
  seed: number; // 난수 상태
  dead: boolean;
  spawned: { tick: number; x: number; y: number; vx: number; vy: number }[]; // 이번 틱에 새로 생긴 화살 (화면 효과용)
};

// ---------- 난수 (정수 연산만) ----------
const nextRand = (s: SimState) => {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export const createSim = (seed: number): SimState => ({
  tick: 0,
  px: ARENA / 2,
  py: ARENA / 2,
  arrows: [],
  nextSpawn: 45,
  seed: seed | 0,
  dead: false,
  spawned: [],
});

// ---------- 난이도 ----------
const seconds = (s: SimState) => s.tick / TICK_HZ;
const arrowSpeed = (t: number) => Math.min(480, 160 + t * 6.5);
const spawnGap = (t: number) => Math.max(7, Math.floor(40 - t * 1.25)); // 틱

// 회전 (각도별 cos/sin을 숫자로 박아 둔다)
const ROT: Record<number, readonly [number, number]> = {
  10: [0.984807753012208, 0.17364817766693033],
  20: [0.9396926207859084, 0.3420201433256687],
  30: [0.8660254037844387, 0.5],
};
const rotate = (vx: number, vy: number, deg: number): [number, number] => {
  const [c, sAbs] = ROT[Math.abs(deg)];
  const sn = deg < 0 ? -sAbs : sAbs;
  return [vx * c - vy * sn, vx * sn + vy * c];
};

/** 판 밖 가장자리 어딘가 (side 0 위, 1 오른쪽, 2 아래, 3 왼쪽) */
const edgePoint = (s: SimState, side: number, along = nextRand(s)) => {
  const m = 34; // 판 밖으로 이만큼
  const p = 20 + along * (ARENA - 40);
  if (side === 0) return { x: p, y: -m };
  if (side === 1) return { x: ARENA + m, y: p };
  if (side === 2) return { x: p, y: ARENA + m };
  return { x: -m, y: p };
};

const addArrow = (s: SimState, x: number, y: number, vx: number, vy: number, kind: ArrowKind) => {
  s.arrows.push({ x, y, vx, vy, born: s.tick, kind });
  s.spawned.push({ tick: s.tick, x, y, vx, vy });
};

/** (x,y)에서 플레이어 쪽으로 speed만큼 */
const aimAt = (s: SimState, x: number, y: number, speed: number): [number, number] => {
  const dx = s.px - x, dy = s.py - y;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  return [(dx / len) * speed, (dy / len) * speed];
};

const spawnPattern = (s: SimState) => {
  const t = seconds(s);
  const speed = arrowSpeed(t);
  const side = Math.floor(nextRand(s) * 4);
  const roll = nextRand(s);

  // 시간이 지날수록 패턴이 늘어난다
  if (t > 24 && roll < 0.16) {
    // 부채꼴 5발
    const p = edgePoint(s, side);
    const [vx, vy] = aimAt(s, p.x, p.y, speed * 0.92);
    addArrow(s, p.x, p.y, vx, vy, "fan");
    for (const deg of [10, -10, 20, -20]) { const [a, b] = rotate(vx, vy, deg); addArrow(s, p.x, p.y, a, b, "fan"); }
    return;
  }
  if (t > 15 && roll < 0.34) {
    // 화살 벽: 한쪽 변에서 나란히 날아오고, 한두 칸이 비어 있다
    const n = 9;
    const gap = Math.floor(nextRand(s) * n);
    const gap2 = t > 30 ? Math.floor(nextRand(s) * n) : -1;
    const v = speed * 0.62;
    const dir = side === 0 ? [0, v] : side === 1 ? [-v, 0] : side === 2 ? [0, -v] : [v, 0];
    for (let i = 0; i < n; i++) {
      if (i === gap || i === gap2) continue;
      const p = edgePoint(s, side, (i + 0.5) / n);
      addArrow(s, p.x, p.y, dir[0], dir[1], "wall");
    }
    return;
  }
  if (t > 9 && roll < 0.55) {
    // 부채꼴 3발
    const p = edgePoint(s, side);
    const [vx, vy] = aimAt(s, p.x, p.y, speed);
    addArrow(s, p.x, p.y, vx, vy, "fan");
    for (const deg of [20, -20]) { const [a, b] = rotate(vx, vy, deg); addArrow(s, p.x, p.y, a, b, "fan"); }
    return;
  }
  if (t > 19 && roll < 0.7) {
    // 양쪽에서 동시에 조준
    for (const sd of [side, (side + 2) % 4]) {
      const p = edgePoint(s, sd);
      const [vx, vy] = aimAt(s, p.x, p.y, speed);
      addArrow(s, p.x, p.y, vx, vy, "aim");
    }
    return;
  }
  if (t > 30 && roll < 0.8) {
    // 화살비: 위쪽에서 비스듬히 여러 발 (조준 안 함)
    for (let i = 0; i < 6; i++) {
      const p = edgePoint(s, 0);
      const [a, b] = rotate(0, speed * 0.8, nextRand(s) < 0.5 ? 10 : -10);
      addArrow(s, p.x, p.y - i * 26, a, b, "rain");
    }
    return;
  }
  // 기본: 조준 한 발 (가끔 두 발 연속)
  const p = edgePoint(s, side);
  const [vx, vy] = aimAt(s, p.x, p.y, speed);
  addArrow(s, p.x, p.y, vx, vy, "aim");
  if (t > 5 && nextRand(s) < 0.3) {
    const q = edgePoint(s, (side + 1 + Math.floor(nextRand(s) * 3)) % 4);
    const [wx, wy] = aimAt(s, q.x, q.y, speed);
    addArrow(s, q.x, q.y, wx, wy, "aim");
  }
};

/** 선분 (ax,ay)-(bx,by)와 점 (cx,cy) 사이 거리의 제곱 (빠른 화살이 몸을 뚫고 지나가지 않게) */
const segDist2 = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let k = l2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / l2 : 0;
  if (k < 0) k = 0; else if (k > 1) k = 1;
  const ex = ax + dx * k - cx, ey = ay + dy * k - cy;
  return ex * ex + ey * ey;
};

/** 한 틱 진행. 죽으면 s.dead = true */
export const stepSim = (s: SimState, input: Input) => {
  if (s.dead) return;
  s.spawned = [];
  const [mx, my] = DIRS[input] ?? DIRS[0];
  s.px = Math.min(ARENA - PLAYER_R, Math.max(PLAYER_R, s.px + mx * PLAYER_SPEED * DT));
  s.py = Math.min(ARENA - PLAYER_R, Math.max(PLAYER_R, s.py + my * PLAYER_SPEED * DT));

  if (s.tick >= s.nextSpawn) {
    spawnPattern(s);
    // 25초부터는 다른 방향에서 조준 화살이 덤으로 날아오는 일이 점점 잦아진다
    const t = seconds(s);
    if (t > 25 && nextRand(s) < Math.min(0.7, (t - 25) * 0.025)) {
      const p = edgePoint(s, Math.floor(nextRand(s) * 4));
      const [vx, vy] = aimAt(s, p.x, p.y, arrowSpeed(t) * 1.05);
      addArrow(s, p.x, p.y, vx, vy, "aim");
    }
    s.nextSpawn = s.tick + spawnGap(seconds(s));
  }

  const r2 = PLAYER_R * PLAYER_R;
  const keep: Arrow[] = [];
  for (const a of s.arrows) {
    const ox = a.x, oy = a.y;
    a.x += a.vx * DT;
    a.y += a.vy * DT;
    if (segDist2(ox, oy, a.x, a.y, s.px, s.py) < r2) s.dead = true;
    const out = a.x < -90 || a.x > ARENA + 90 || a.y < -200 || a.y > ARENA + 90;
    if (!out) keep.push(a);
  }
  s.arrows = keep;
  s.tick++;
};

// ---------- 입력 기록 (같은 입력이 이어지면 [입력, 틱 수]로 묶는다) ----------
export type InputRuns = [Input, number][];

export const pushInput = (runs: InputRuns, input: Input) => {
  const last = runs[runs.length - 1];
  if (last && last[0] === input) last[1]++;
  else runs.push([input, 1]);
};

/**
 * 서버 확인용: 시드와 입력 기록으로 처음부터 다시 돌린다.
 * 입력이 끝나는 바로 그 틱에 죽어야 정상 기록이다. 버틴 틱 수를 돌려주고, 안 맞으면 null.
 */
export const replay = (seed: number, runs: unknown): number | null => {
  if (!Array.isArray(runs) || runs.length > MAX_TICKS) return null;
  const s = createSim(seed);
  let total = 0;
  for (const run of runs) {
    if (!Array.isArray(run) || run.length !== 2) return null;
    const [input, count] = run as [unknown, unknown];
    if (!Number.isInteger(input) || (input as number) < 0 || (input as number) > 8) return null;
    if (!Number.isInteger(count) || (count as number) < 1) return null;
    total += count as number;
    if (total > MAX_TICKS) return null;
    for (let i = 0; i < (count as number); i++) {
      if (s.dead) return null; // 죽은 뒤에도 입력이 남아 있으면 이상한 기록
      stepSim(s, input as Input);
    }
  }
  return s.dead ? s.tick : null;
};

export const ticksToMs = (ticks: number) => Math.round((ticks * 1000) / TICK_HZ);
export const fmtSurvive = (ms: number) => `${(ms / 1000).toFixed(2)}초`;
