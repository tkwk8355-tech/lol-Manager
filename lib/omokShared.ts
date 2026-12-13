// =============================================================
// 오목: 서버/화면이 함께 쓰는 상수 · 규칙 · 타입
// - 15 × 15 판, 흑이 먼저 둔다. 가로·세로·대각선으로 5개 이상 이으면 승리.
// - 쌍삼 금지: 한 수로 열린 3이 두 개 이상 생기면 둘 수 없다 (흑백 모두). 단, 그 수로 5목이 되면 둘 수 있다.
// - 한 수에 TURN_MS 안에 두지 않으면 시간패.
// =============================================================

export const OMOK_SIZE = 15;
export const OMOK_CELLS = OMOK_SIZE * OMOK_SIZE;
export const TURN_MS = 30_000;
export const MAX_IN_ROOM = 10; // 대국자 2명 + 관전자
export const STAR_POINTS = [[3, 3], [3, 11], [7, 7], [11, 3], [11, 11]] as const;

// 판돈: 시작할 때 두 사람에게서 똑같이 빼 두고, 이긴 사람이 합계(2배)를 가져간다. 무승부면 돌려준다.
export const OMOK_BET_OPTIONS = [0, 10, 30, 50, 100, 200, 500] as const;
// 순위에 들려면 이만큼은 둬야 한다 (몇 판 안 둔 100% 승률이 1등이 되지 않게)
export const OMOK_RANK_MIN_GAMES = { week: 3, all: 5 } as const;

export class OmokGameError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type Stone = 0 | 1 | 2; // 0 빈칸, 1 흑, 2 백
export type Color = 1 | 2;
export const BLACK: Color = 1;
export const WHITE: Color = 2;
export const COLOR_NAME: Record<Color, string> = { 1: "흑", 2: "백" };
export const other = (c: Color): Color => (c === BLACK ? WHITE : BLACK);

const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]] as const;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < OMOK_SIZE && y < OMOK_SIZE;
const at = (board: ArrayLike<number>, x: number, y: number) => (inside(x, y) ? board[y * OMOK_SIZE + x] : -1);

/** idx에 color 돌이 놓였다고 보고, 5개 이상 이어진 줄이 있으면 그 칸들을 돌려준다. */
export const fiveLine = (board: ArrayLike<number>, idx: number, color: Color): number[] | null => {
  const x0 = idx % OMOK_SIZE, y0 = Math.floor(idx / OMOK_SIZE);
  for (const [dx, dy] of DIRS) {
    const line = [idx];
    for (let s = 1; at(board, x0 + dx * s, y0 + dy * s) === color; s++) line.push((y0 + dy * s) * OMOK_SIZE + x0 + dx * s);
    for (let s = 1; at(board, x0 - dx * s, y0 - dy * s) === color; s++) line.unshift((y0 - dy * s) * OMOK_SIZE + x0 - dx * s);
    if (line.length >= 5) return line;
  }
  return null;
};

/** 한 방향으로 (x0,y0)를 지나는 연속 돌 개수와 양 끝이 비었는지 */
const runInfo = (board: ArrayLike<number>, x0: number, y0: number, dx: number, dy: number, color: Color) => {
  let a = 1, b = 1;
  while (at(board, x0 + dx * a, y0 + dy * a) === color) a++;
  while (at(board, x0 - dx * b, y0 - dy * b) === color) b++;
  const len = a + b - 1;
  const openA = at(board, x0 + dx * a, y0 + dy * a) === 0;
  const openB = at(board, x0 - dx * b, y0 - dy * b) === 0;
  return { len, open: openA && openB };
};

/**
 * idx에 둔 돌이 이 방향으로 '열린 3'을 만드는지.
 * 같은 줄의 빈칸 하나를 더 채웠을 때 양쪽이 열린 4(딱 4개)가 되는 칸이 있으면 열린 3으로 본다.
 */
const makesOpenThree = (board: number[], idx: number, dx: number, dy: number, color: Color) => {
  const x0 = idx % OMOK_SIZE, y0 = Math.floor(idx / OMOK_SIZE);
  for (let s = -4; s <= 4; s++) {
    if (s === 0) continue;
    const x = x0 + dx * s, y = y0 + dy * s;
    if (at(board, x, y) !== 0) continue;
    const i = y * OMOK_SIZE + x;
    board[i] = color;
    const r = runInfo(board, x0, y0, dx, dy, color);
    // 새로 채운 칸까지 한 줄로 이어져서 정확히 4개 + 양 끝이 열림
    const contains = r.len === 4 && runInfo(board, x, y, dx, dy, color).len === 4;
    board[i] = 0;
    if (contains && r.open) return true;
  }
  return false;
};

/** idx에 color를 두면 쌍삼(열린 3이 2개 이상)인지. 5목이 되는 수는 금수가 아니다. */
export const isDoubleThree = (board: ArrayLike<number>, idx: number, color: Color) => {
  if (board[idx] !== 0) return false;
  const b = Array.from(board);
  b[idx] = color;
  if (fiveLine(b, idx, color)) return false;
  let threes = 0;
  for (const [dx, dy] of DIRS) {
    if (makesOpenThree(b, idx, dx, dy, color)) threes++;
    if (threes >= 2) return true;
  }
  return false;
};

export const cellName = (idx: number) => {
  const x = idx % OMOK_SIZE, y = Math.floor(idx / OMOK_SIZE);
  return `${"ABCDEFGHJKLMNOP"[x]}${OMOK_SIZE - y}`;
};

// ------------------------------ 타입 ------------------------------

export type OmokStatus = "lobby" | "playing" | "done";
export type OmokEndReason = "five" | "resign" | "timeout" | "left" | "full";

export type OmokMember = { userId: number; nickname: string; wins: number };

export type OmokRoomView = {
  id: number;
  name: string;
  hostId: number;
  status: OmokStatus;
  board: Stone[];
  moveCount: number;
  lastMove: number | null;
  turn: Color;
  turnEndsAt: number;
  seats: Record<Color, number | null>; // 흑/백에 앉은 사람 userId
  members: OmokMember[]; // 대국자 + 관전자
  winner: Color | null;
  winLine: number[] | null;
  endReason: OmokEndReason | null;
  bet: number; // 한 사람이 거는 포인트 (0이면 판돈 없음)
  betAgreed: number[]; // 판돈에 동의한 대국자 userId
  ready: number[]; // 준비 완료를 누른 대국자 userId
  starting: boolean; // 판돈을 빼는 중 (잠깐)
  serverNow: number;
};

export type OmokRoomSummary = {
  id: number;
  name: string;
  status: OmokStatus;
  memberCount: number;
  hostNickname: string;
  black: string | null;
  white: string | null;
  bet: number;
};

// 오목 순위 (1인 1줄)
export type OmokRankRow = {
  userId: number;
  nickname: string;
  wins: number;
  losses: number;
  draws: number;
  games: number;
  winRate: number; // 0~100, 소수 첫째 자리
};
