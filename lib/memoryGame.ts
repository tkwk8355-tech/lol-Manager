// =============================================================
// 카드 짝 맞추기: 서버 메모리 상태
// - 카드 위치는 새 판을 시작할 때 화면에도 다 보낸다. 뒤집는 순간 핑과 상관없이 얼굴이 바로 뜨게 하려는 것.
//   (개발자 도구로 정답을 볼 수 있다는 점은 감수하기로 함)
// - 화면은 뒤집은 카드를 누른 순서대로 계속 알려 주고, 서버는 같은 규칙으로 판을 따라가며 확인한다.
// - 시간은 서버가 잰다: 첫 카드를 뒤집은 시각 ~ 마지막 짝을 맞춘 시각.
// - 규칙: 두 장을 뒤집어 같으면 그대로 열림. 다르면 다음 카드를 뒤집을 때 둘 다 다시 덮인다.
// =============================================================

import { CHAMPION_POOL } from "./championPool";

export const MEMORY_COLS = 6;
export const MEMORY_ROWS = 4;
export const MEMORY_CARDS = MEMORY_COLS * MEMORY_ROWS;
export const MEMORY_PAIRS = MEMORY_CARDS / 2;

const SESSION_MS = 15 * 60_000; // 이보다 오래된 판은 버린다

type Session = {
  faces: string[];
  matched: boolean[];
  open: number[];
  firstAt: number;
  createdAt: number;
  flips: number;
  done: boolean;
};

export type FlipResult = {
  face: string;
  closed: [number, number] | null; // 이번에 다시 덮인 두 장 (직전에 틀린 짝)
  matched: [number, number] | null; // 이번에 맞춘 짝
  flips: number;
  done: boolean;
  timeMs: number | null; // done일 때만
};

export class MemoryGameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const g = globalThis as unknown as { __memorySessions?: Map<number, Session> };
const sessions = (g.__memorySessions ??= new Map<number, Session>());

const shuffle = <T,>(arr: T[]) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const cleanup = (now: number) => {
  for (const [id, s] of sessions) if (now - s.createdAt > SESSION_MS) sessions.delete(id);
};

/** 새 판. faces = 카드 24장의 챔피언(자리 순서대로), preload = 쓰이는 챔피언 12명 (그림 미리 불러오기용) */
export const startMemory = (userId: number) => {
  const now = Date.now();
  cleanup(now);
  const champs = shuffle(CHAMPION_POOL.slice()).slice(0, MEMORY_PAIRS);
  const faces = shuffle([...champs, ...champs]);
  sessions.set(userId, {
    faces,
    matched: Array(MEMORY_CARDS).fill(false),
    open: [],
    firstAt: 0,
    createdAt: now,
    flips: 0,
    done: false,
  });
  return { cols: MEMORY_COLS, rows: MEMORY_ROWS, faces: faces.slice(), preload: champs };
};

export const flipMemory = (userId: number, index: unknown): FlipResult => {
  const s = sessions.get(userId);
  if (!s) throw new MemoryGameError("진행 중인 판이 없어요. 다시 시작해 주세요.", 404);
  if (s.done) throw new MemoryGameError("이미 끝난 판이에요.", 409);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= MEMORY_CARDS) throw new MemoryGameError("잘못된 카드예요.");
  if (s.matched[i]) throw new MemoryGameError("이미 맞춘 카드예요.", 409);

  const now = Date.now();
  let closed: [number, number] | null = null;
  // 틀린 두 장이 아직 열려 있으면 먼저 덮는다. 화면은 0.7초 뒤 이미 덮었으니,
  // 방금 틀린 카드를 다시 눌러도 되는 게 맞다 (예전엔 덮기 전에 검사해서 '이미 열린 카드' 오류 → 판이 끝나 버렸다)
  if (s.open.length === 2) { closed = [s.open[0], s.open[1]]; s.open = []; }
  if (s.open.includes(i)) throw new MemoryGameError("이미 열린 카드예요.", 409);
  if (!s.firstAt) s.firstAt = now;
  s.open.push(i);
  s.flips++;

  let matched: [number, number] | null = null;
  if (s.open.length === 2) {
    const [a, b] = s.open;
    if (s.faces[a] === s.faces[b]) {
      s.matched[a] = true; s.matched[b] = true;
      s.open = [];
      matched = [a, b];
    }
  }
  s.done = s.matched.every(Boolean);
  const result: FlipResult = { face: s.faces[i], closed, matched, flips: s.flips, done: s.done, timeMs: s.done ? now - s.firstAt : null };
  if (s.done) sessions.delete(userId);
  return result;
};
