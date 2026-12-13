import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { isChatGame } from "@/lib/liveChatShared";
import { LiveChatError, postChat, readChat } from "@/lib/liveChat";

// =============================================================
// 관전 채팅 (고스톱 · 오목 · 장기) — 자주 부르므로 DB 없이 쿠키 서명만 확인한다
// GET  /api/minigame/livechat?game=gostop&room=3&after=12 → { messages } (after 보다 새 것만)
// POST { game, room, text } → { message }
// 방에 들어와 있는 사람만 (lib/liveChat.ts 가 각 게임 방 상태로 확인)
// =============================================================

export const dynamic = "force-dynamic";

const fail = (err: unknown) => {
  if (err instanceof LiveChatError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/livechat]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
};

const userOf = (req: NextRequest) => verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value)?.userId ?? null;

export async function GET(req: NextRequest) {
  const uid = userOf(req);
  if (!uid) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const game = p.get("game");
  const room = Number(p.get("room"));
  const after = Number(p.get("after") ?? 0);
  if (!isChatGame(game) || !Number.isInteger(room)) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  try {
    return NextResponse.json({ messages: readChat(game, room, uid, Number.isFinite(after) ? after : 0) });
  } catch (err) { return fail(err); }
}

export async function POST(req: NextRequest) {
  const uid = userOf(req);
  if (!uid) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { game?: unknown; room?: unknown; text?: unknown } | null;
  const room = Number(body?.room);
  if (!isChatGame(body?.game) || !Number.isInteger(room)) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  try {
    return NextResponse.json({ message: postChat(body.game, room, uid, body.text) });
  } catch (err) { return fail(err); }
}
