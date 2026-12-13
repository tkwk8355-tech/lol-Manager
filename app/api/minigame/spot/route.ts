import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { saveTimeRecord, timeRankingResponse } from "@/lib/timeRank";
import { SPOT_COUNTDOWN_MS, SPOT_ENABLED, SPOT_ROUNDS, replaySpot } from "@/lib/spotShared";
import { SPOT_PHOTOS } from "@/lib/spotPhotos";

// =============================================================
// 미니게임: 틀린그림 찾기 — 기록 저장 + 랭킹 (시간이 짧을수록 위)
// GET  /api/minigame/spot?period=week|all  → 랭킹(1인 최단 기록) + 내 순위
// POST { action: "start" }                 → 시드(3라운드 그림 순서를 정하는 값) + 시작 시각 기록
// POST { action: "submit", timeMs, rounds } → 서버가 클릭을 처음부터 따라가 확인 → 기록 = 3장 클리어 시간 (헛클릭 5번이면 사망이라 기록 없음)
// =============================================================

export const dynamic = "force-dynamic";

const MIN_MS_PER_FIND = 250; // 사람 손으로는 이보다 빠를 수 없다
const MAX_PLAY_MS = 60 * 60_000;
const CLOCK_SLACK_MS = 1_500;
const SUBMIT_SLACK_MS = 15_000;

type Session = { at: number; seed: number };
const g = globalThis as unknown as { _spotStarts?: Map<number, Session> };
const starts = (g._spotStarts ??= new Map<number, Session>());

export async function GET(req: NextRequest) {
  return timeRankingResponse(req, "spot_records", "spot");
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  const { userId, nickname } = auth.session;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  if (body.action === "start") {
    if (!SPOT_ENABLED || SPOT_PHOTOS.length < SPOT_ROUNDS) return NextResponse.json({ error: "틀린그림 찾기는 준비 중이에요." }, { status: 403 });
    const seed = (Math.random() * 0x7fffffff) | 0;
    starts.set(userId, { at: Date.now(), seed });
    return NextResponse.json({ seed });
  }
  if (body.action !== "submit") return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });

  const session = starts.get(userId);
  const timeMs = typeof body.timeMs === "number" && Number.isInteger(body.timeMs) ? body.timeMs : null;
  if (!session || timeMs === null) return NextResponse.json({ error: "기록을 확인할 수 없어요. 다시 해 주세요." }, { status: 400 });
  starts.delete(userId);

  const replay = replaySpot(session.seed, body.rounds);
  if (!replay) return NextResponse.json({ error: "기록이 이상해요. 다시 해 주세요." }, { status: 400 });

  const played = Date.now() - session.at - SPOT_COUNTDOWN_MS;
  const plausible = timeMs >= replay.finds * MIN_MS_PER_FIND && timeMs <= MAX_PLAY_MS
    && timeMs <= played + CLOCK_SLACK_MS && timeMs >= played - SUBMIT_SLACK_MS;
  if (!plausible) return NextResponse.json({ error: "기록 시간이 맞지 않아요. 다시 해 주세요." }, { status: 400 });

  const total = timeMs;
  try {
    const record = await saveTimeRecord("spot_records", userId, nickname, total, { misses: replay.misses });
    return NextResponse.json({ ...record, misses: replay.misses });
  } catch (err) {
    console.error("[minigame/spot]", err);
    return NextResponse.json({ error: "기록 저장에 실패했어요." }, { status: 500 });
  }
}
