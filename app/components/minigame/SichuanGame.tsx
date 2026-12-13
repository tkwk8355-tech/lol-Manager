"use client";

// =============================================================
// 미니게임: 사천성 (1~8단계 연속 · 시간 기록)
// - 같은 동물 패 두 개를 누르면, 꺾임 2번 이하의 빈 길(판 바깥 한 줄 포함)로 이어질 때 사라진다.
// - 1단계(4×4) → 8단계(12×7)까지 쉬지 않고 이어서, 다 깨는 데 걸린 시간이 기록.
// - 판 · 자동 섞기는 서버가 준 시드로 lib/sichuanShared.ts가 만든다 (서버도 같은 코드로 다시 따라가 확인).
// - 세로로 긴 화면(폰)에서는 판을 눕혀 보여준다. 규칙은 가로세로를 바꿔도 같아서 그대로 쓴다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ui from "./AimGame.module.css";
import styles from "./SichuanGame.module.css";
import TimeRankPanel, { fmtRecord } from "./TimeRankPanel";
import {
  SICHUAN_COUNTDOWN_MS, SICHUAN_STAGES, SICHUAN_STAGE_COUNT, applySichuanMove, makeSichuanStage,
  type PathPoint, type SichuanBoard, type SichuanMove, SICHUAN_TILES,
} from "@/lib/sichuanShared";
import { setSoundEnabled, sfx, unlockAudio } from "./tetrisSound";

const API = "/api/minigame/sichuan";
const SOUND_KEY = "sichuan-sound";
const VERTICAL_QUERY = "(max-width: 700px) and (orientation: portrait)";
const TILE_W = 0.78; // 패 가로:세로 (세로로 긴 패 모양)
const PAD = 0.55; // 판 바깥 길이 지나가는 여백 (패 높이 기준)
const PATH_MS = 320;
const VANISH_MS = 260;

type Phase = "ready" | "loading" | "countdown" | "playing" | "submitting" | "result";
type Vanish = { id: number; index: number; value: number; at: number };
type Flash = { id: number; points: PathPoint[] };
type Result = { timeMs: number; best: number; isNewBest: boolean; weekRank: number | null; moves: number; shuffles: number };

type Game = {
  seed: number;
  stage: number;
  board: SichuanBoard;
  shuffles: number;
  moves: SichuanMove[][];
  startAt: number;
  splits: number[]; // 단계마다 끝난 시각(시작 기준 ms)
};


export default function SichuanGame() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [, setTick] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [vanish, setVanish] = useState<Vanish[]>([]);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [wrong, setWrong] = useState<{ id: number; index: number } | null>(null);
  const [countN, setCountN] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [sound, setSound] = useState(true);
  const [vertical, setVertical] = useState(false);
  const [rankKey, setRankKey] = useState(0);

  const phaseRef = useRef<Phase>("ready");
  const gameRef = useRef<Game | null>(null);
  const selRef = useRef<number | null>(null);
  const idRef = useRef(0);
  const rerender = () => setTick(t => t + 1);
  const goPhase = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const select = (i: number | null) => { selRef.current = i; setSelected(i); };

  useEffect(() => {
    try { const on = localStorage.getItem(SOUND_KEY) !== "0"; setSound(on); setSoundEnabled(on); } catch { /* 무시 */ }
    const mq = window.matchMedia(VERTICAL_QUERY);
    const apply = () => setVertical(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  const toggleSound = () => setSound(prev => {
    const on = !prev;
    setSoundEnabled(on);
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
    return on;
  });

  // ---------- 시작 ----------
  const start = useCallback(async () => {
    if (phaseRef.current === "loading" || phaseRef.current === "submitting") return;
    unlockAudio();
    goPhase("loading");
    setError(""); setResult(null); select(null); setVanish([]); setFlash(null); setBanner(null); setToast(null);
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || typeof json?.seed !== "number") { setError(json?.error ?? "시작하지 못했어요. 로그인 상태를 확인해 주세요."); goPhase("ready"); return; }
    const seed = json.seed as number;
    gameRef.current = { seed, stage: 0, board: makeSichuanStage(seed, 0), shuffles: 0, moves: [], startAt: 0, splits: [] };
    setElapsed(0);
    goPhase("countdown");
  }, []);

  // 카운트다운 3 · 2 · 1 → 시작
  useEffect(() => {
    if (phase !== "countdown") return;
    const began = performance.now();
    let last = 0;
    const t = window.setInterval(() => {
      const left = SICHUAN_COUNTDOWN_MS - (performance.now() - began);
      const n = Math.max(1, Math.ceil(left / (SICHUAN_COUNTDOWN_MS / 3)));
      if (left <= 0) {
        clearInterval(t);
        const g = gameRef.current;
        if (!g) return;
        g.startAt = performance.now();
        sfx.go();
        setBanner({ id: ++idRef.current, text: "1단계" });
        goPhase("playing");
        return;
      }
      if (n !== last) { last = n; setCountN(n); sfx.count(); }
    }, 30);
    return () => clearInterval(t);
  }, [phase]);

  // 시간 표시
  useEffect(() => {
    if (phase !== "playing") return;
    const t = window.setInterval(() => { const g = gameRef.current; if (g?.startAt) setElapsed(performance.now() - g.startAt); }, 50);
    return () => clearInterval(t);
  }, [phase]);

  // ---------- 끝 ----------
  const finish = async (g: Game) => {
    const timeMs = Math.round(performance.now() - g.startAt);
    setElapsed(timeMs);
    goPhase("submitting");
    sfx.finish();
    const res = await fetch(API, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit", timeMs, stages: g.moves }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json) { setError(json?.error ?? "기록 저장에 실패했어요."); goPhase("result"); return; }
    setResult(json);
    goPhase("result");
    setRankKey(k => k + 1);
  };

  // ---------- 패 누르기 ----------
  const press = (i: number) => {
    const g = gameRef.current;
    if (!g || phaseRef.current !== "playing") return;
    const v = g.board[i];
    if (v < 0) return;
    const sel = selRef.current;
    if (sel === null || g.board[sel] < 0) { select(i); sfx.move(); return; }
    if (sel === i) { select(null); return; }
    if (g.board[sel] !== v) { select(i); sfx.move(); return; }

    const move: SichuanMove = [sel, i];
    const res = applySichuanMove(g.board, g.seed, g.stage, g.shuffles, move);
    if (!res) {
      // 같은 그림인데 길이 없다
      setWrong({ id: ++idRef.current, index: i });
      sfx.lock();
      select(i);
      return;
    }
    const now = performance.now();
    (g.moves[g.stage] ??= []).push(move);
    setVanish(list => [...list.filter(x => now - x.at < VANISH_MS),
      { id: ++idRef.current, index: sel, value: v, at: now }, { id: ++idRef.current, index: i, value: v, at: now }]);
    setFlash({ id: ++idRef.current, points: res.path });
    g.board = res.board;
    g.shuffles = res.shuffles;
    select(null);

    if (g.board.every(x => x < 0)) {
      g.splits.push(Math.round(now - g.startAt));
      if (g.stage + 1 >= SICHUAN_STAGE_COUNT) { finish(g); return; }
      g.stage++;
      g.board = makeSichuanStage(g.seed, g.stage);
      g.shuffles = 0;
      setVanish([]);
      setBanner({ id: ++idRef.current, text: `${g.stage + 1}단계` });
      sfx.clear(4);
    } else {
      sfx.clear(1);
      if (res.shuffled) { setToast({ id: ++idRef.current, text: "이을 짝이 없어서 섞었어요" }); sfx.hold(); }
    }
    rerender();
  };

  // Esc 그만하기 · R 시작
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const ph = phaseRef.current;
      if (e.code === "Escape" && (ph === "playing" || ph === "countdown")) { gameRef.current = null; select(null); goPhase("ready"); return; }
      if (e.code === "KeyR" && !e.repeat && (ph === "ready" || ph === "result")) { e.preventDefault(); start(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [start]);

  // 효과는 정해진 시간 뒤 지운다
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(f => (f?.id === flash.id ? null : f)), PATH_MS); return () => clearTimeout(t); }, [flash]);
  useEffect(() => { if (!vanish.length) return; const t = setTimeout(() => setVanish(l => l.filter(x => performance.now() - x.at < VANISH_MS)), VANISH_MS + 20); return () => clearTimeout(t); }, [vanish]);
  useEffect(() => { if (!banner) return; const t = setTimeout(() => setBanner(b => (b?.id === banner.id ? null : b)), 1000); return () => clearTimeout(t); }, [banner]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(b => (b?.id === toast.id ? null : b)), 1600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { if (!wrong) return; const t = setTimeout(() => setWrong(w => (w?.id === wrong.id ? null : w)), 350); return () => clearTimeout(t); }, [wrong]);

  // ---------- 그리기 ----------
  const g = gameRef.current;
  const stage = g?.stage ?? 0;
  const { cols, rows } = SICHUAN_STAGES[stage];
  const showBoard = !!g && (phase === "countdown" || phase === "playing" || phase === "submitting" || phase === "result");
  const board: SichuanBoard = g?.board ?? Array(cols * rows).fill(-1);
  const dc = vertical ? rows : cols; // 화면 칸 수
  const dr = vertical ? cols : rows; // 화면 줄 수
  const VW = (dc + 2 * PAD) * TILE_W, VH = dr + 2 * PAD; // 바깥 여백 포함한 판 크기 (패 높이 = 1)
  const place = (x: number, y: number) => (vertical ? { x: y, y: x } : { x, y }); // 판 좌표 → 화면 좌표
  const tileStyle = (index: number) => {
    const p = place(index % cols, Math.floor(index / cols));
    return { left: `${((p.x + PAD) * TILE_W / VW) * 100}%`, top: `${((p.y + PAD) / VH) * 100}%`, width: `${(TILE_W / VW) * 100}%`, height: `${(1 / VH) * 100}%` };
  };
  // 길 좌표: 판 안은 패 가운데, 바깥 한 줄(-1 / 끝+1)은 여백 가운데
  const along = (v: number, n: number) => (v < 0 ? PAD / 2 : v >= n ? PAD + n + PAD / 2 : PAD + v + 0.5);
  const pathPoints = flash?.points.map(pt => { const p = place(pt.x, pt.y); return `${along(p.x, dc) * TILE_W},${along(p.y, dr)}`; }).join(" ");
  const left = board.filter(v => v >= 0).length;
  const shownTime = phase === "ready" || phase === "loading" || phase === "countdown" ? 0 : elapsed;

  return (
    <div className={ui.page}>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>🐼 사천성</h2>
          <p className={ui.sub}>같은 동물 패 두 개를 꺾임 2번 이하로 이으면 사라져요. 1단계부터 8단계까지 다 깨는 시간이 짧을수록 순위가 올라가요. (폰에서도 돼요)</p>
        </div>
        <button className={ui.soundBtn} onClick={toggleSound} aria-label={sound ? "소리 끄기" : "소리 켜기"}>
          {sound ? "🔊 소리 켜짐" : "🔇 소리 꺼짐"}
        </button>
      </div>

      <div className={ui.layout}>
        <div className={ui.stageCol}>
          <div className={`${ui.stage} ${styles.stage}`}>
            <div className={styles.hud}>
              <div className={styles.stages} aria-label={`${stage + 1}단계 / 8단계`}>
                {SICHUAN_STAGES.map((_, s) => (
                  <i key={s} className={s < stage || phase === "result" || phase === "submitting" ? styles.done : s === stage && showBoard ? styles.now : ""}>{s + 1}</i>
                ))}
              </div>
              <div className={styles.hudRight}>
                <div><span>남은 패</span><b>{showBoard ? left : "-"}</b></div>
                <div><span>시간</span><b>{fmtRecord(shownTime)}</b></div>
              </div>
            </div>

            <div className={styles.boardWrap} style={{ maxWidth: vertical ? `calc((100svh - 330px) * ${VW / VH})` : `max(420px, calc((100vh - 290px) * ${VW / VH}))` }}>
              <div className={styles.board} style={{ aspectRatio: `${VW} / ${VH}` }}>
                {showBoard && board.map((v, i) => (v < 0 ? null : (
                  <button
                    key={`${stage}-${i}`}
                    type="button"
                    className={`${styles.tile} ${selected === i ? styles.sel : ""} ${wrong?.index === i ? styles.wrong : ""} ${phase === "countdown" ? styles.hidden : ""}`}
                    style={tileStyle(i)}
                    onPointerDown={e => { if (e.button === 0) { e.preventDefault(); press(i); } }}
                    aria-label={SICHUAN_TILES[v].name}
                  >
                    <span className={styles.face}>
                      {phase !== "countdown" && <span className={styles.emoji} aria-hidden>{SICHUAN_TILES[v].emoji}</span>}
                    </span>
                  </button>
                )))}
                {vanish.map(x => (
                  <span key={x.id} className={`${styles.tile} ${styles.vanish}`} style={tileStyle(x.index)}>
                    <span className={styles.face}>
                      <span className={styles.emoji} aria-hidden>{SICHUAN_TILES[x.value].emoji}</span>
                    </span>
                  </span>
                ))}
                {flash && (
                  <svg key={flash.id} className={styles.path} viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="none" aria-hidden>
                    <polyline points={pathPoints} />
                  </svg>
                )}
                {banner && phase === "playing" && <div key={banner.id} className={styles.banner}>{banner.text}</div>}
                {toast && <div key={toast.id} className={styles.toast}>{toast.text}</div>}
                {phase === "countdown" && <div key={countN} className={styles.count}>{countN}</div>}
              </div>
            </div>

            {(phase === "ready" || phase === "loading") && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  <div className={ui.bigIcon}>🀄</div>
                  <h3>사천성 1~8단계</h3>
                  <ul className={ui.rules}>
                    <li>같은 동물 패 두 개를 차례로 눌러요</li>
                    <li>둘 사이를 <b>꺾임 2번 이하</b>의 빈 길로 이을 수 있으면 사라져요 (판 바깥으로 돌아가도 돼요)</li>
                    <li>판을 다 비우면 바로 다음 단계 · <b>8단계</b>까지 걸린 시간이 기록</li>
                    <li>이을 짝이 없으면 자동으로 섞여요</li>
                  </ul>
                  {error && <p className={ui.errorText}>{error}</p>}
                  <button className={`btn-primary ${ui.startBtn}`} onClick={start} disabled={phase === "loading"}>
                    {phase === "loading" ? "준비 중…" : "시작하기"}
                  </button>
                  <p className={styles.hint}><kbd>R</kbd> 시작 · 게임 중 <kbd>Esc</kbd> 그만하기</p>
                </div>
              </div>
            )}

            {(phase === "submitting" || phase === "result") && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  {phase === "submitting" ? (
                    <div className={ui.saving}>기록 확인 중…</div>
                  ) : result ? (
                    <>
                      {result.isNewBest && <div className={ui.newBest}>🎉 개인 신기록!</div>}
                      <div className={ui.scoreLabel}>8단계 완주</div>
                      <div className={`${ui.score} ${styles.score}`}>{fmtRecord(result.timeMs)}</div>
                      <div className={ui.stats}>
                        <div><b>{result.moves}</b><span>없앤 짝</span></div>
                        <div><b>{result.shuffles}</b><span>자동 섞기</span></div>
                        <div><b>{fmtRecord(result.best)}</b><span>내 최고</span></div>
                      </div>
                      {g && g.splits.length === SICHUAN_STAGE_COUNT && (
                        <div className={styles.splits}>
                          {g.splits.map((t, s) => <span key={s}><em>{s + 1}</em>{fmtRecord(t - (g.splits[s - 1] ?? 0))}</span>)}
                        </div>
                      )}
                      <div className={ui.meta}>{result.weekRank ? `이번 주 ${result.weekRank}위` : " "}</div>
                      <button className={`btn-primary ${ui.startBtn}`} onClick={start}>다시 하기</button>
                    </>
                  ) : (
                    <>
                      <p className={ui.errorText}>{error || "기록 저장에 실패했어요."}</p>
                      <button className={`btn-primary ${ui.startBtn}`} onClick={start}>다시 하기</button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <TimeRankPanel api={API} refreshKey={rankKey} />
      </div>
    </div>
  );
}
