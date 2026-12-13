import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { listRooms as listOmok } from "@/lib/omokGame";
import { listRooms as listJanggi } from "@/lib/janggiGame";
import { listRooms as listLiar, LIAR_MAX_PLAYERS } from "@/lib/liarGame";
import { listRooms as listGostop } from "@/lib/gostopRoom";
import { listRooms as listWordchain, WORDCHAIN_MAX_PLAYERS } from "@/lib/wordchainGame";
import { listRooms as listBoardgame, boardGameInfo } from "@/lib/boardgameGame";
import type { LiveRoom } from "@/lib/liveRoomShared";
import { onlineCount, touchPresence } from "@/lib/presence";

// =============================================================
// 같이 하기 게임(오목 · 장기 · 라이어 게임 · 고스톱 · 끝말잇기 · 보드게임)에서 지금 사람을 기다리는 방 목록.
// 상단 알림 띠(LiveRoomTicker)가 몇 초마다 부른다 → DB를 거치지 않고 쿠키 서명만 확인한다.
// GET /api/minigame/live → { rooms: LiveRoom[], online: number }  online = 지금 접속자 수 (lib/presence.ts)
// =============================================================

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  // 콘텐츠를 못 여는 계정(주장 · 내전 전용)에는 보여줄 필요가 없다
  if (session.scrimOnly || session.role === "captain") return NextResponse.json({ rooms: [] });
  touchPresence(session.userId);

  const rooms: LiveRoom[] = [];
  try {
    for (const r of listOmok()) {
      if (r.status !== "lobby") continue;
      rooms.push({
        key: `omok-${r.id}`, game: "omok", href: "/content/omok", name: r.name, host: r.hostNickname,
        count: (r.black ? 1 : 0) + (r.white ? 1 : 0), max: 2, bet: r.bet,
      });
    }
    for (const r of listJanggi()) {
      if (r.status !== "lobby") continue;
      rooms.push({
        key: `janggi-${r.id}`, game: "janggi", href: "/content/janggi", name: r.name, host: r.hostNickname,
        count: (r.cho ? 1 : 0) + (r.han ? 1 : 0), max: 2, bet: r.bet,
      });
    }
    for (const r of listLiar()) {
      if (r.status !== "lobby" || r.memberCount >= LIAR_MAX_PLAYERS) continue;
      rooms.push({ key: `liar-${r.id}`, game: "liar", href: "/content/liar", name: r.name, host: r.host, count: r.memberCount, max: LIAR_MAX_PLAYERS });
    }
    for (const r of listGostop()) {
      if (r.status === "playing" || r.seated >= 2) continue;
      rooms.push({ key: `gostop-${r.id}`, game: "gostop", href: "/content/gostop", name: r.name, host: r.host, count: r.seated, max: 2 });
    }
    for (const r of listWordchain()) {
      if (r.status !== "lobby" || r.memberCount >= WORDCHAIN_MAX_PLAYERS) continue;
      rooms.push({ key: `wordchain-${r.id}`, game: "wordchain", href: "/content/wordchain", name: r.name, host: r.host, count: r.memberCount, max: WORDCHAIN_MAX_PLAYERS });
    }
    for (const r of listBoardgame()) {
      if (r.status === "playing" || r.memberCount >= r.max) continue;
      const info = boardGameInfo(r.game);
      rooms.push({ key: `boardgame-${r.id}`, game: "boardgame", href: "/content/boardgame", name: `${info.icon} ${r.name}`, host: r.host, count: r.memberCount, max: r.max });
    }
  } catch (err) {
    console.error("[minigame/live]", err);
  }
  return NextResponse.json({ rooms, online: onlineCount() });
}
