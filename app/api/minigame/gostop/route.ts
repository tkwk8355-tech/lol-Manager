import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  GostopGameError, chongtong, createRoom, goStop, joinRoom, leaveRoom, listRooms, pickFlip, pickGukjin, play, setReady, sit, syncRoom,
} from "@/lib/gostopRoom";
import type { PlayAction } from "@/lib/gostopEngine";

// =============================================================
// 미니게임: 고스톱 온라인 1대1 — 방 상태가 서버 메모리에 있으므로 캐시하지 않는다. 폰에서도 할 수 있다.
// GET  /api/minigame/gostop → 방 목록
// POST { action: create|join|leave|sync|sit|ready|play|flippick|gukjin|gostop|chongtong, roomId, ... }
//   flippick: { card } — 뒤집은 패가 바닥 같은 달 2장과 맞았을 때 먹을 바닥 패
//   ready: { ready: true|false } — 두 자리 모두 준비 완료면 바로 시작
//   chongtong: { win: true|false } — 총통으로 바로 이기기 / 계속 치기
// =============================================================

export const dynamic = "force-dynamic";

type Body = { action?: string; roomId?: unknown; ready?: unknown; name?: unknown; seat?: unknown; move?: unknown; asPi?: unknown; go?: unknown; card?: unknown; win?: unknown };

const toErrorResponse = (err: unknown) => {
  if (err instanceof GostopGameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/gostop]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
};

/** 화면이 보낸 수를 엔진 형식으로 (모양만 확인, 규칙은 엔진이 확인) */
const parseMove = (v: unknown): PlayAction | null => {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  if (m.type === "dummy") return { type: "dummy" };
  if (m.type === "bomb" && Number.isInteger(m.month)) return { type: "bomb", month: Number(m.month) };
  if (m.type === "card" && Number.isInteger(m.card)) {
    return {
      type: "card", card: Number(m.card),
      pick: Number.isInteger(m.pick) ? Number(m.pick) : undefined,
      shake: m.shake === true,
    };
  }
  return null;
};

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ rooms: listRooms() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  const roomId = Number(body.roomId);

  try {
    // 자주 오는 요청은 DB 조회 없이 쿠키 서명만 확인한다.
    if (["sync", "play", "flippick", "gukjin", "gostop", "chongtong"].includes(body.action)) {
      const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const uid = session.userId;
      switch (body.action) {
        case "sync": return NextResponse.json({ room: syncRoom(uid, roomId) });
        case "play": {
          const move = parseMove(body.move);
          if (!move) return NextResponse.json({ error: "잘못된 수" }, { status: 400 });
          return NextResponse.json({ room: play(uid, roomId, move) });
        }
        case "flippick": {
          if (!Number.isInteger(body.card)) return NextResponse.json({ error: "잘못된 패" }, { status: 400 });
          return NextResponse.json({ room: pickFlip(uid, roomId, Number(body.card)) });
        }
        case "gukjin": return NextResponse.json({ room: pickGukjin(uid, roomId, body.asPi === true) });
        case "chongtong": return NextResponse.json({ room: chongtong(uid, roomId, body.win === true) });
        default: return NextResponse.json({ room: goStop(uid, roomId, body.go === true) });
      }
    }

    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = { userId: auth.session.userId, nickname: auth.session.nickname };

    switch (body.action) {
      case "create":
        return NextResponse.json({ room: createRoom(user, String(body.name ?? "")) });
      case "join":
        return NextResponse.json({ room: joinRoom(user, roomId) });
      case "leave":
        leaveRoom(user.userId, roomId);
        return NextResponse.json({ ok: true });
      case "sit": {
        const seat = body.seat === 0 || body.seat === 1 ? body.seat : null;
        return NextResponse.json({ room: sit(user.userId, roomId, seat) });
      }
      case "ready":
        return NextResponse.json({ room: await setReady(user.userId, roomId, body.ready !== false) });
      default:
        return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
