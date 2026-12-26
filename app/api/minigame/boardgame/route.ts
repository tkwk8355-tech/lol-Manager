import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  BoardgameError, chat, createRoom, joinRoom, leaveRoom, listRooms, setReady, startGame, syncRoom,
  splendorBuy, splendorDiscard, splendorPass, splendorReserve, splendorTake,
  jungleGive, jungleGuess, junglePass, junglePeek,
  landAnswer, landPick, landRescue, landRoll, landSell,
  mysteryAccuse, mysteryEnd, mysteryGuess, mysteryMove, mysteryShow,
} from "@/lib/boardgameGame";

// =============================================================
// 미니게임: 보드게임 방 — 방 상태가 서버 메모리에 있으므로 캐시하지 않는다. 폰에서도 할 수 있다.
// GET  /api/minigame/boardgame → 방 목록
// POST { action, roomId, ... }
//   방: create { name, game } | join | leave | sync | ready { ready } | start | chat { text }
//   스플렌더: take { gems: Gem[] } | reserve { cardId } 또는 { tier } | buy { cardId } | discard { color } | pass
//   정글 포커: jgive { card, to, claim } | jguess { saidTrue } | jpeek | jpass { to, claim }
//   도둑 잡기: mmove { place } | mguess { person, tool } | mshow { card } | maccuse { person, tool, place } | mend
//   지구 한 바퀴: lroll { dice: 1|2 } | lrescue | lanswer { yes } | lpick { cell | null } | lsell { cell }
// =============================================================

export const dynamic = "force-dynamic";

type Body = {
  action?: string; roomId?: unknown; name?: unknown; game?: unknown; ready?: unknown; text?: unknown;
  gems?: unknown; cardId?: unknown; tier?: unknown; color?: unknown;
  card?: unknown; to?: unknown; claim?: unknown; saidTrue?: unknown;
  person?: unknown; tool?: unknown; place?: unknown;
  dice?: unknown; yes?: unknown; cell?: unknown;
};

const toErrorResponse = (err: unknown) => {
  if (err instanceof BoardgameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/boardgame]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
};

// 자주 오는 요청(폴링 · 게임 행동 · 채팅)은 DB 조회 없이 쿠키 서명만 확인한다.
const FAST = new Set(["sync", "chat", "take", "reserve", "buy", "discard", "pass", "jgive", "jguess", "jpeek", "jpass", "mmove", "mguess", "mshow", "maccuse", "mend", "lroll", "lrescue", "lanswer", "lpick", "lsell"]);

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
    if (FAST.has(body.action)) {
      const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const uid = session.userId;
      switch (body.action) {
        case "sync": return NextResponse.json({ room: syncRoom(uid, roomId) });
        case "chat": return NextResponse.json({ room: chat(uid, roomId, body.text) });
        case "take": return NextResponse.json({ room: splendorTake(uid, roomId, body.gems) });
        case "reserve": return NextResponse.json({ room: splendorReserve(uid, roomId, body.cardId, body.tier) });
        case "buy": return NextResponse.json({ room: splendorBuy(uid, roomId, body.cardId) });
        case "discard": return NextResponse.json({ room: splendorDiscard(uid, roomId, body.color) });
        case "jgive": return NextResponse.json({ room: jungleGive(uid, roomId, body.card, body.to, body.claim) });
        case "jguess": return NextResponse.json({ room: jungleGuess(uid, roomId, body.saidTrue) });
        case "jpeek": return NextResponse.json({ room: junglePeek(uid, roomId) });
        case "jpass": return NextResponse.json({ room: junglePass(uid, roomId, body.to, body.claim) });
        case "mmove": return NextResponse.json({ room: mysteryMove(uid, roomId, body.place) });
        case "mguess": return NextResponse.json({ room: mysteryGuess(uid, roomId, body.person, body.tool) });
        case "mshow": return NextResponse.json({ room: mysteryShow(uid, roomId, body.card) });
        case "maccuse": return NextResponse.json({ room: mysteryAccuse(uid, roomId, body.person, body.tool, body.place) });
        case "mend": return NextResponse.json({ room: mysteryEnd(uid, roomId) });
        case "lroll": return NextResponse.json({ room: landRoll(uid, roomId, body.dice) });
        case "lrescue": return NextResponse.json({ room: landRescue(uid, roomId) });
        case "lanswer": return NextResponse.json({ room: landAnswer(uid, roomId, body.yes) });
        case "lpick": return NextResponse.json({ room: landPick(uid, roomId, body.cell) });
        case "lsell": return NextResponse.json({ room: landSell(uid, roomId, body.cell) });
        default: return NextResponse.json({ room: splendorPass(uid, roomId) });
      }
    }

    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = { userId: auth.session.userId, nickname: auth.session.nickname };

    switch (body.action) {
      case "create":
        return NextResponse.json({ room: createRoom(user, String(body.name ?? ""), body.game) });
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
