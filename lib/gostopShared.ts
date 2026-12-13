// =============================================================
// 고스톱 온라인(1대1): 서버 · 화면이 함께 쓰는 상수 · 타입 (lib/gostopRoom.ts 참고)
// =============================================================

import type { GsState } from "./gostopEngine";

export const GOSTOP_POINT_PER_SCORE = 0.5; // 점당 포인트 (0.5배)
/** 옮길 포인트 = 점수 × 점당 포인트, 소수점은 버린다 (11점 → 5P) */
export const gostopPointsFor = (score: number) => Math.floor(score * GOSTOP_POINT_PER_SCORE);
export const GOSTOP_MIN_POINTS = 30; // 이만큼은 있어야 앉아서 칠 수 있다
export const GOSTOP_TURN_MS = 30_000; // 한 번 고르는 시간. 넘기면 자동으로 친다
export const GOSTOP_LEAVE_SCORE = 7; // 판 중에 나가면 최소 이만큼(또는 상대 현재 점수) 진 걸로
export const GOSTOP_MAX_IN_ROOM = 6; // 두 명 + 구경

export class GostopGameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type GostopStatus = "lobby" | "playing" | "done";

export type GostopSeatView = { userId: number; nickname: string; points: number | null } | null;

export type GostopSettle = {
  winnerSeat: 0 | 1 | null; // null = 나가리
  score: number; // 계산된 점수
  paid: number; // 실제로 옮긴 포인트 (진 사람 포인트가 모자라면 적다)
  reason: "score" | "left" | "nagari";
  lines: string[];
  pending: boolean; // DB 정산 중
};

export type GostopRoomView = {
  id: number;
  name: string;
  hostId: number;
  status: GostopStatus;
  /** 보는 사람 기준으로 돌려 준 자리: [0] = 나(구경꾼은 첫 자리), [1] = 상대 */
  seats: [GostopSeatView, GostopSeatView];
  mySeat: 0 | 1 | null; // 원래 자리 번호
  /** seats 와 같은 순서(보는 사람 기준)로 준비 완료 여부. 두 자리 모두 준비하면 바로 시작한다 */
  ready: [boolean, boolean];
  members: { userId: number; nickname: string }[];
  /** 보는 사람 기준으로 돌린 판 (p[0] = 나). 상대 손패 · 더미는 -1 로 가린다 */
  game: GsState | null;
  seq: number; // 판이 바뀔 때마다 +1
  turnSeq: number; // 패를 낼 때마다 +1 (화면 움직임용)
  turnEndsAt: number;
  auto: boolean; // 방금 시간이 지나 자동으로 쳤나
  settle: GostopSettle | null;
  serverNow: number;
};

export type GostopRoomSummary = {
  id: number; name: string; host: string; status: GostopStatus; seated: number; memberCount: number; players: string[];
};
