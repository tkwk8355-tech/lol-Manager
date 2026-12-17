import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  LiarGameError, backToLobby, chat, createRoom, describe, guessWord, joinRoom, leaveRoom, listRooms, setAutoReady, setReady, setSettings, startGame, syncRoom, vote,
} from "@/lib/liarGame";
import { getLiarTopics } from "@/lib/liarTopics";

// =============================================================
// 미니게임: 라이어 게임 — 방 상태가 서버 메모리에 있으므로 캐시하지 않는다. 폰에서도 할 수 있다.
// GET  /api/minigame/liar → 방 목록
// POST { action: create|join|leave|sync|settings|ready|autoReady|start|describe|chat|vote|guess|lobby, roomId, ... }
// =============================================================

export const dynamic = "force-dynamic";

type Body = { action?: string; roomId?: unknown; name?: unknown; text?: unknown; target?: unknown; category?: unknown; rounds?: unknown; fool?: unknown; ready?: unknown };

const toErrorResponse = (err: unknown) => {
  if (err instanceof LiarGameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/liar]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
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
    if (["sync", "chat", "describe", "vote", "guess"].includes(body.action)) {
      const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const uid = session.userId;
      switch (body.action) {
        case "sync": return NextResponse.json({ room: syncRoom(uid, roomId) });
        case "chat": return NextResponse.json({ room: chat(uid, roomId, body.text) });
        case "describe": return NextResponse.json({ room: describe(uid, roomId, body.text) });
        case "vote": return NextResponse.json({ room: vote(uid, roomId, Number(body.target)) });
        default: return NextResponse.json({ room: guessWord(uid, roomId, body.text) });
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
      case "settings": {
        const input: { category?: string; rounds?: 1 | 2; fool?: boolean } = {};
        if (body.category !== undefined) input.category = String(body.category);
        if (body.rounds !== undefined) input.rounds = Number(body.rounds) === 2 ? 2 : 1;
        if (body.fool !== undefined) input.fool = body.fool === true;
        const topics = input.category !== undefined ? await getLiarTopics() : {};
        return NextResponse.json({ room: setSettings(user.userId, roomId, input, topics) });
      }
      case "ready":
        return NextResponse.json({ room: setReady(user.userId, roomId, body.ready === true) });
      case "autoReady":
        return NextResponse.json({ room: setAutoReady(user.userId, roomId, body.ready === true) });
      case "start":
        return NextResponse.json({ room: startGame(user.userId, roomId, await getLiarTopics(true)) });
      case "lobby":
        return NextResponse.json({ room: backToLobby(user.userId, roomId) });
      default:
        return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
