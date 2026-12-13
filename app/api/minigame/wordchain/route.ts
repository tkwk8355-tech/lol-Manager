import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  WordchainGameError, chat, createRoom, joinRoom, leaveRoom, listRooms, setReady, startGame, submitWord, syncRoom,
} from "@/lib/wordchainGame";

// =============================================================
// 미니게임: 끝말잇기 — 방 상태가 서버 메모리에 있으므로 캐시하지 않는다. 폰에서도 할 수 있다.
// GET  /api/minigame/wordchain → 방 목록
// POST { action: create|join|leave|sync|ready|start|word|chat, roomId, ... }
//      create: { name, winTarget } — 몇 번 이기면 우승인지는 방을 만들 때 정한다
// =============================================================

export const dynamic = "force-dynamic";

type Body = { action?: string; roomId?: unknown; name?: unknown; winTarget?: unknown; word?: unknown; text?: unknown; ready?: unknown };

const toErrorResponse = (err: unknown) => {
  if (err instanceof WordchainGameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/wordchain]", err);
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
    if (body.action === "sync" || body.action === "word" || body.action === "chat") {
      const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const uid = session.userId;
      if (body.action === "sync") return NextResponse.json({ room: syncRoom(uid, roomId) });
      if (body.action === "word") return NextResponse.json({ room: submitWord(uid, roomId, body.word) });
      return NextResponse.json({ room: chat(uid, roomId, body.text) });
    }

    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = { userId: auth.session.userId, nickname: auth.session.nickname };

    switch (body.action) {
      case "create":
        return NextResponse.json({ room: createRoom(user, String(body.name ?? ""), body.winTarget) });
      case "join":
        return NextResponse.json({ room: joinRoom(user, roomId) });
      case "leave":
        leaveRoom(user.userId, roomId);
        return NextResponse.json({ ok: true });
      case "ready":
        return NextResponse.json({ room: setReady(user.userId, roomId, body.ready === true) });
      case "start":
        return NextResponse.json({ room: startGame(user.userId, roomId) });
      default:
        return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
