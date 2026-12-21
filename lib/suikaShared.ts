// =============================================================
// 수박게임: 서버/화면이 함께 쓰는 물리 · 규칙 (누적 점수 랭킹)
// - 위에서 과일을 떨어뜨리고, 같은 과일 두 개가 닿으면 다음 과일로 합쳐진다.
//   체리 → 딸기 → 포도 → 한라봉 → 감 → 사과 → 배 → 복숭아 → 파인애플 → 멜론 → 수박. 수박 + 수박은 둘 다 사라진다.
// - 점수는 합쳐질 때만 오른다: 합쳐진 과일 단계 n(체리 = 1)마다 1 + 2 + … + n 점 (1 · 3 · 6 · … · 66).
// - 떨어지는 과일은 체리 ~ 감(1 ~ 5단계) 중 무작위. 시간 제한 없음.
// - 과일이 위쪽 점선 위에 2초 넘게 걸쳐 있으면 게임 오버.
// - 1초 60틱 고정. 같은 시드 + 같은 입력이면 어디서 돌려도 결과가 같다 (+ − × ÷ · sqrt 만 씀, 정렬은 안정 정렬).
//   그래서 서버는 화면이 보낸 [틱, x] 떨어뜨리기 기록을 처음부터 다시 돌려 점수를 확인한다.
// =============================================================

export const BOX_W = 600; // 통 안쪽 너비
export const BOX_H = 800; // 통 안쪽 높이
export const LINE_Y = 150; // 이 위로 넘치면 위험 (점선)
export const DROP_Y = 70; // 떨어뜨리기 전 과일 높이
export const TICK_HZ = 60;
export const DROP_COOLDOWN = 36; // 다음 과일을 떨어뜨릴 수 있을 때까지 (0.6초)
export const OVER_GRACE = 70; // 막 떨어뜨리거나 합쳐진 과일은 이만큼은 점선 위에 있어도 봐준다
export const OVER_LIMIT = 120; // 점선 위에 2초 넘게 있으면 게임 오버
export const COUNTDOWN_MS = 1_400;
export const MAX_TICKS = 6 * 60 * 60 * TICK_HZ; // 6시간 넘는 기록은 받지 않는다 (사실상 시간 제한 없음)
export const MAX_DROPS = 30_000;
export const SPAWN_LEVELS = 5; // 체리 ~ 감

export const FRUITS = [
  { name: "체리", r: 17, color: "#e8344a" },
  { name: "딸기", r: 24, color: "#ff5b6e" },
  { name: "포도", r: 31, color: "#9a5bd6" },
  { name: "한라봉", r: 38, color: "#ffa62b" },
  { name: "감", r: 46, color: "#ff7b1f" },
  { name: "사과", r: 56, color: "#e93a3a" },
  { name: "배", r: 65, color: "#e6d36a" },
  { name: "복숭아", r: 75, color: "#ffb3b8" },
  { name: "파인애플", r: 87, color: "#f7d046" },
  { name: "멜론", r: 99, color: "#9ee07a" },
  { name: "수박", r: 113, color: "#2f9e44" },
] as const;
export const MAX_LEVEL = FRUITS.length - 1;

/** n단계 과일 두 개가 합쳐질 때 점수 (체리 + 체리 = 1, 수박 + 수박 = 66) */
export const mergeScore = (level: number) => ((level + 1) * (level + 2)) / 2;

const G = 0.3; // 중력 (px/틱²)
const AIR = 0.996; // 공기 저항
const ITER = 6; // 겹침 풀기 반복
const FLOOR_FRICTION = 0.12; // 바닥에 닿으면 옆으로 구르는 속도를 이만큼 줄인다
const PUSH = 0.82; // 겹침을 한 번에 이만큼 푼다 (1 이면 튄다)
const MERGE_SLOP = 0.6; // 이만큼 가까우면 '닿았다'
const MAX_SPEED = 14; // 틱당 최대 속도 (px)
const MAX_UP = 4; // 위로 튀는 최대 속도 (px/틱)

export type Fruit = { id: number; level: number; x: number; y: number; px: number; py: number; age: number; over: number };
export type MergeEvent = { x: number; y: number; level: number; score: number; vanish: boolean };

export type SimState = {
  seed: number;
  tick: number;
  fruits: Fruit[];
  nextId: number;
  drops: number; // 지금까지 떨어뜨린 수
  lastDrop: number;
  score: number;
  over: boolean;
  merges: MergeEvent[]; // 이번 틱에 합쳐진 것 (화면 효과용)
};

// ------------------------------ 난수 (정수만) ------------------------------

const mix = (a: number, b: number) => {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** n번째로 떨어뜨릴 과일 단계 (0 ~ 4) */
export const fruitAt = (seed: number, n: number) => mix(seed, n + 7) % SPAWN_LEVELS;

export const createSim = (seed: number): SimState => ({
  seed: seed | 0, tick: 0, fruits: [], nextId: 1, drops: 0, lastDrop: -DROP_COOLDOWN, score: 0, over: false, merges: [],
});

export const currentLevel = (s: SimState) => fruitAt(s.seed, s.drops);
export const nextLevel = (s: SimState) => fruitAt(s.seed, s.drops + 1);
export const canDrop = (s: SimState) => !s.over && s.tick - s.lastDrop >= DROP_COOLDOWN;
/** 떨어뜨릴 수 있는 x 범위로 자르기 (정수) */
export const clampDropX = (x: number, level: number) => {
  const r = FRUITS[level].r;
  return Math.max(r, Math.min(BOX_W - r, Math.round(x)));
};

const addFruit = (s: SimState, level: number, x: number, y: number): Fruit => {
  const f: Fruit = { id: s.nextId++, level, x, y, px: x, py: y, age: 0, over: 0 };
  s.fruits.push(f);
  return f;
};

/** 떨어뜨리기. 정상 입력이면 true */
const drop = (s: SimState, x: number): boolean => {
  if (!canDrop(s)) return false;
  const level = currentLevel(s);
  if (x !== clampDropX(x, level)) return false;
  addFruit(s, level, x, DROP_Y);
  s.drops++;
  s.lastDrop = s.tick;
  return true;
};

const sortByLeft = (a: Fruit, b: Fruit) => (a.x - FRUITS[a.level].r) - (b.x - FRUITS[b.level].r) || a.id - b.id;

/** 한 틱 진행. dropX 가 있으면 먼저 떨어뜨린다. 떨어뜨리기가 받아들여졌으면 true */
export const stepSim = (s: SimState, dropX: number | null): boolean => {
  if (s.over) return false;
  s.merges = [];
  const dropped = dropX !== null && drop(s, dropX);

  // 1) 움직이기 (Verlet)
  for (const f of s.fruits) {
    const vx = (f.x - f.px) * AIR, vy = (f.y - f.py) * AIR;
    f.px = f.x; f.py = f.y;
    f.x += vx; f.y += vy + G;
  }

  // 2) 겹침 풀기 + 같은 과일 닿으면 합치기 예약
  const merged = new Set<number>();
  const pairs: [Fruit, Fruit][] = [];
  for (let it = 0; it < ITER; it++) {
    const arr = s.fruits;
    arr.sort(sortByLeft);
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      const ra = FRUITS[a.level].r;
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        const rb = FRUITS[b.level].r;
        if (b.x - rb > a.x + ra) break; // 정렬돼 있어서 더 볼 필요 없음
        const dx = b.x - a.x, dy = b.y - a.y;
        const rr = ra + rb;
        const d2 = dx * dx + dy * dy;
        if (d2 >= (rr + MERGE_SLOP) * (rr + MERGE_SLOP)) continue;
        if (a.level === b.level && !merged.has(a.id) && !merged.has(b.id)) {
          merged.add(a.id); merged.add(b.id);
          pairs.push(a.id < b.id ? [a, b] : [b, a]);
          continue;
        }
        if (d2 >= rr * rr || merged.has(a.id) || merged.has(b.id)) continue;
        let d = Math.sqrt(d2), nx: number, ny: number;
        if (d < 1e-6) { d = 1e-6; nx = a.id < b.id ? 1 : -1; ny = 0; } else { nx = dx / d; ny = dy / d; }
        const overlap = (rr - d) * PUSH;
        const ma = ra * ra, mb = rb * rb, sum = ma + mb;
        a.x -= nx * overlap * (mb / sum); a.y -= ny * overlap * (mb / sum);
        b.x += nx * overlap * (ma / sum); b.y += ny * overlap * (ma / sum);
      }
    }
    // 벽 · 바닥 (벽은 미끄럽다: 벽에 붙어 공중에 멈춰 있지 않게)
    for (const f of arr) {
      const r = FRUITS[f.level].r;
      if (f.y > BOX_H - r) f.y = BOX_H - r;
      if (f.x < r) f.x = r;
      else if (f.x > BOX_W - r) f.x = BOX_W - r;
    }
  }
  // 바닥에 닿은 과일은 옆으로 구르는 속도를 줄인다 (틱마다 한 번)
  // + 속도 제한: 큰 과일이 생기며 작은 과일을 세게 밀어도 통 밖으로 튀어 날아가지 않게 (위로는 더 약하게)
  for (const f of s.fruits) {
    if (f.y >= BOX_H - FRUITS[f.level].r - 0.5) f.px += (f.x - f.px) * FLOOR_FRICTION;
    const vx = f.x - f.px, vy = f.y - f.py;
    const v2 = vx * vx + vy * vy;
    if (v2 > MAX_SPEED * MAX_SPEED) {
      const k = MAX_SPEED / Math.sqrt(v2);
      f.px = f.x - vx * k; f.py = f.y - vy * k;
    }
    if (f.y - f.py < -MAX_UP) f.py = f.y + MAX_UP;
  }

  // 3) 합치기 (id 순서대로)
  if (pairs.length) {
    pairs.sort((p, q) => p[0].id - q[0].id);
    const gone = new Set<number>();
    const born: [number, number, number][] = [];
    for (const [a, b] of pairs) {
      gone.add(a.id); gone.add(b.id);
      const score = mergeScore(a.level);
      s.score += score;
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      const vanish = a.level === MAX_LEVEL;
      s.merges.push({ x, y, level: vanish ? a.level : a.level + 1, score, vanish });
      if (!vanish) born.push([a.level + 1, x, y]);
    }
    s.fruits = s.fruits.filter(f => !gone.has(f.id));
    for (const [level, x, y] of born) {
      const r = FRUITS[level].r;
      addFruit(s, level, Math.max(r, Math.min(BOX_W - r, x)), Math.min(BOX_H - r, y));
    }
  }

  // 4) 넘침 확인
  for (const f of s.fruits) {
    f.age++;
    if (f.age > OVER_GRACE && f.y - FRUITS[f.level].r < LINE_Y) {
      f.over++;
      if (f.over > OVER_LIMIT) s.over = true;
    } else f.over = 0;
  }
  s.tick++;
  return dropped;
};

// ------------------------------ 입력 기록 · 서버 확인 ------------------------------

/** [틱, x] — 받아들여진 떨어뜨리기만 */
export type Drops = [number, number][];

/** 서버 확인용: endTick 바로 그때 게임 오버여야 정상 기록. 맞으면 { score, ticks, drops }, 이상하면 null */
export const replay = (seed: number, drops: unknown, endTick: unknown): { score: number; ticks: number; drops: number } | null => {
  if (!Array.isArray(drops) || drops.length > MAX_DROPS) return null;
  if (!Number.isInteger(endTick) || (endTick as number) < 1 || (endTick as number) > MAX_TICKS) return null;
  const end = endTick as number;
  let prev = -1;
  for (const d of drops) {
    if (!Array.isArray(d) || d.length !== 2) return null;
    const [t, x] = d as [unknown, unknown];
    if (!Number.isInteger(t) || (t as number) <= prev || (t as number) >= end) return null;
    if (!Number.isInteger(x) || (x as number) < 0 || (x as number) > BOX_W) return null;
    prev = t as number;
  }
  const s = createSim(seed);
  let i = 0;
  while (s.tick < end) {
    if (s.over) return null;
    const d = drops[i] as [number, number] | undefined;
    let x: number | null = null;
    if (d && d[0] === s.tick) { x = d[1]; i++; }
    const ok = stepSim(s, x);
    if (x !== null && !ok) return null;
  }
  if (!s.over || i !== drops.length) return null;
  return { score: s.score, ticks: s.tick, drops: s.drops };
};
