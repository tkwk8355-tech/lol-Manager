import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { saveTimeRecord, timeRankingResponse } from "@/lib/timeRank";
import {
  MINE_CELLS, MINE_MAX_OPEN_PER_REQUEST, MINE_SAFE_CELLS, floodOpen, isMineCell, placeMines, type MineOpened,
} from "@/lib/minesweeperShared";

// =============================================================
// 미니게임: 지뢰찾기 중급 (16×16 · 지뢰 40개) — 기록 저장 + 랭킹 (시간이 짧을수록 위)
// GET  /api/minigame/minesweeper?period=week|all → 랭킹(1인 최단 기록) + 내 순위
// POST { action: "start" }                 → 새 판 (지뢰는 첫 클릭 때 서버가 놓는다)
// POST { action: "open", cells, t }         → 칸 열기. 지뢰 위치는 서버만 알고 열린 칸 숫자만 돌려준다.
//      cells: 열 칸 번호들 (보통 1칸, 숫자 칸 누르기면 주변 최대 8칸)
//      t: 화면이 잰 '첫 클릭부터 지금까지' ms. 마지막 칸을 열면 이 값을 서버 시간과 맞춰 보고 기록한다.
// 응답: { opened: [[칸, 숫자]...] } / 지뢰를 밟으면 { boom, mines } / 다 열면 { opened, win: 기록 }
// =============================================================

export const dynamic = "force-dynamic";

const MIN_CLEAR_MS = 4_000; // 중급을 이보다 빨리 깰 수는 없다
const MAX_PLAY_MS = 60 * 60_000;
const CLOCK_SLACK_MS = 1_500; // 화면 시계가 서버보다 앞설 수 있는 정도
const LATENCY_SLACK_MS = 15_000; // 요청이 늦게 도착할 수 있는 정도

type Session = {
  createdAt: number;
  mines: boolean[] | null; // 첫 클릭 전에는 없음
  opened: boolean[];
  openedCount: number;
  firstAt: number; // 첫 클릭 요청이 도착한 시각
  clicks: number; // 열기 요청 수
};
const g = globalThis as unknown as { _mineSessions?: Map<number, Session> };
const sessions = (g._mineSessions ??= new Map<number, Session>());

const newSession = (): Session => ({
  createdAt: Date.now(), mines: null, opened: Array<boolean>(MINE_CELLS).fill(false), openedCount: 0, firstAt: 0, clicks: 0,
});

const minesOf = (mines: boolean[]) => mines.flatMap((m, i) => (m ? [i] : []));

export async function GET(req: NextRequest) {
  return timeRankingResponse(req, "minesweeper_records", "minesweeper");
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId, nickname } = auth.session;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  if (body.action === "start") {
    sessions.set(userId, newSession());
    return NextResponse.json({ ok: true });
  }
  if (body.action !== "open") return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });

  const s = sessions.get(userId);
  if (!s || Date.now() - s.createdAt > MAX_PLAY_MS) {
    sessions.delete(userId);
    return NextResponse.json({ error: "게임이 끝났거나 오래됐어요. 다시 시작해 주세요.", expired: true }, { status: 400 });
  }
  const cells = Array.isArray(body.cells) ? body.cells : null;
  if (!cells || cells.length === 0 || cells.length > MINE_MAX_OPEN_PER_REQUEST || !cells.every(isMineCell)) {
    return NextResponse.json({ error: "잘못된 칸이에요." }, { status: 400 });
  }
  const t = typeof body.t === "number" && Number.isFinite(body.t) ? Math.round(body.t) : null;
  if (t === null) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  // 첫 클릭: 이제 지뢰를 놓는다 (누른 칸과 그 주변은 비움)
  if (!s.mines) {
    s.mines = placeMines(cells[0] as number);
    s.firstAt = Date.now();
  }
  s.clicks++;

  const opened: MineOpened[] = [];
  for (const c of cells as number[]) {
    if (s.opened[c]) continue;
    const res = floodOpen(s.mines, s.opened, c);
    if (!res) {
      sessions.delete(userId);
      return NextResponse.json({ opened, boom: c, mines: minesOf(s.mines) });
    }
    opened.push(...res);
    s.openedCount += res.length;
  }

  if (s.openedCount < MINE_SAFE_CELLS) return NextResponse.json({ opened });

  // ---------- 다 열었다: 시간 확인 후 기록 ----------
  sessions.delete(userId);
  const mines = minesOf(s.mines);
  const played = Date.now() - s.firstAt;
  const plausible = t >= MIN_CLEAR_MS && t <= MAX_PLAY_MS && t <= played + CLOCK_SLACK_MS && t >= played - LATENCY_SLACK_MS;
  if (!plausible) {
    return NextResponse.json({ opened, mines, error: "기록 시간이 맞지 않아요. 다시 해 주세요." });
  }
  try {
    const record = await saveTimeRecord("minesweeper_records", userId, nickname, t, { clicks: s.clicks });
    return NextResponse.json({ opened, mines, win: { ...record, clicks: s.clicks } });
  } catch (err) {
    console.error("[minigame/minesweeper]", err);
    return NextResponse.json({ opened, mines, error: "기록 저장에 실패했어요." });
  }
}
