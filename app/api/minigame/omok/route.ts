import { NextRequest, NextResponse } from "next/server";
import { requireAuth, verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  OmokGameError, agreeBet, createRoom, joinRoom, leaveRoom, listRooms, placeStone, rematch, resign, setBet, setReady, sit, startGame, syncRoom,
  BLACK, WHITE, type Color,
} from "@/lib/omokGame";
import { loadOmokRanking } from "@/lib/omokRecord";

// =============================================================
// 미니게임: 오목 — 방 상태가 서버 메모리에 있으므로 캐시하지 않는다. 폰에서도 할 수 있다.
// GET  /api/minigame/omok                 → 방 목록
// GET  /api/minigame/omok?period=week|all → 승률 순위(상위 20명) + 내 전적
// POST { action: create|join|leave|sit|ready|start|rematch|place|resign|sync|bet|agree, roomId, ... }
// =============================================================

const RANK_LIMIT = 20;

export const dynamic = "force-dynamic";

type OmokAction =
  | { action: "create"; name?: string }
  | { action: "join" | "leave" | "start" | "rematch" | "resign" | "sync"; roomId: number }
  | { action: "sit"; roomId: number; color: Color | null }
  | { action: "place"; roomId: number; idx: number }
  | { action: "bet"; roomId: number; bet: number }
  | { action: "agree"; roomId: number; agree: boolean }
  | { action: "ready"; roomId: number; ready: boolean };

const toErrorResponse = (err: unknown) => {
  if (err instanceof OmokGameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/omok]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
};

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const periodParam = req.nextUrl.searchParams.get("period");
  if (!periodParam) return NextResponse.json({ rooms: listRooms() });

  const period = periodParam === "all" ? "all" : "week";
  try {
    const { all, ranked, minGames } = await loadOmokRanking(period);
    const myIndex = ranked.findIndex(r => r.userId === auth.session.userId);
    const mine = all.find(r => r.userId === auth.session.userId) ?? null;
    return NextResponse.json({
      period,
      minGames,
      ranking: ranked.slice(0, RANK_LIMIT),
      me: mine ? { ...mine, rank: myIndex >= 0 ? myIndex + 1 : null } : null,
      total: ranked.length,
    });
  } catch (err) {
    console.error("[minigame/omok] 순위", err);
    return NextResponse.json({ error: "순위를 불러오지 못했어요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as OmokAction | null;
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  try {
    // 자주 오는 요청(sync · place)은 DB 조회 없이 쿠키 서명만 확인한다.
    if (body.action === "sync" || body.action === "place") {
      const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
      const roomId = Number(body.roomId);
      if (body.action === "sync") return NextResponse.json({ room: syncRoom(session.userId, roomId) });
      return NextResponse.json({ room: placeStone(session.userId, roomId, Number((body as { idx?: unknown }).idx)) });
    }

    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = { userId: auth.session.userId, nickname: auth.session.nickname };

    switch (body.action) {
      case "create":
        return NextResponse.json({ room: createRoom(user, String(body.name ?? "")) });
      case "join":
        return NextResponse.json({ room: joinRoom(user, Number(body.roomId)) });
      case "leave":
        leaveRoom(user.userId, Number(body.roomId));
        return NextResponse.json({ ok: true });
      case "sit": {
        const color = body.color === BLACK || body.color === WHITE ? body.color : null;
        return NextResponse.json({ room: sit(user.userId, Number(body.roomId), color) });
      }
      case "start":
        return NextResponse.json({ room: await startGame(user.userId, Number(body.roomId)) });
      case "rematch":
        return NextResponse.json({ room: await rematch(user.userId, Number(body.roomId)) });
      case "bet":
        return NextResponse.json({ room: setBet(user.userId, Number(body.roomId), Number(body.bet)) });
      case "ready":
        return NextResponse.json({ room: setReady(user.userId, Number(body.roomId), body.ready === true) });
      case "agree":
        return NextResponse.json({ room: agreeBet(user.userId, Number(body.roomId), body.agree === true) });
      case "resign":
        return NextResponse.json({ room: resign(user.userId, Number(body.roomId)) });
      default:
        return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
