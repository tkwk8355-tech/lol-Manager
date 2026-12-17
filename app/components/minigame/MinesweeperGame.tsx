"use client";

// =============================================================
// 미니게임: 지뢰찾기 중급 (16×16 · 지뢰 40개 · 시간 기록)
// - 왼쪽 클릭: 칸 열기 / 오른쪽 클릭: 깃발 / 열린 숫자 칸 클릭: 주변 깃발 수가 맞으면 나머지 한 번에 열기
// - 폰: 길게 누르면 깃발
// - 지뢰 위치는 서버만 안다 (lib/minesweeperShared.ts · api/minigame/minesweeper).
//   칸을 열 때마다 서버에 물어보고, 요청은 하나씩 차례로 보낸다 (순서가 꼬이지 않게).
// - 시간은 첫 클릭부터 마지막 칸을 연 순간까지 (서버 응답 기다리는 시간은 빼고 잰다).
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ui from "./AimGame.module.css";
import styles from "./MinesweeperGame.module.css";
import TimeRankPanel, { fmtRecord } from "./TimeRankPanel";
import {
  MINE_CELLS, MINE_COLS, MINE_COUNT, MINE_ROWS, mineNeighbors, type MineOpened,
} from "@/lib/minesweeperShared";
import { setSoundEnabled, sfx, unlockAudio } from "./tetrisSound";

const API = "/api/minigame/minesweeper";
const SOUND_KEY = "minesweeper-sound";
const LONG_PRESS_MS = 380;
const LOSE_REVEAL_MS = 900; // 지뢰를 밟으면 판을 잠깐 보여 준 뒤 결과 창

type Phase = "ready" | "loading" | "playing" | "won" | "lost";
type Win = { timeMs: number; best: number; isNewBest: boolean; weekRank: number | null; clicks: number };
type OpenRes = { opened?: MineOpened[]; boom?: number; mines?: number[]; win?: Win; error?: string; expired?: boolean };

const UNOPENED = -1;

const FlagIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M6.5 3v18" stroke="#c9d1e0" strokeWidth="2" strokeLinecap="round" />
    <path d="M7.5 3.6h12l-3.2 4.7 3.2 4.7h-12z" fill="#ff6b6b" />
  </svg>
);
const MineIcon = ({ color = "#0f131b" }: { color?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <g stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" /></g>
    <circle cx="12" cy="12" r="6.2" fill={color} />
    <circle cx="9.8" cy="9.8" r="1.7" fill="#fff" opacity=".8" />
  </svg>
);
/** 가운데 얼굴 버튼: 평소 · 누르는 중 · 성공 · 실패 */
const Face = ({ mood }: { mood: "smile" | "wow" | "cool" | "dead" }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9.2" />
    {mood === "dead" ? (
      <><path d="m7.8 8.8 2.4 2.4M10.2 8.8l-2.4 2.4M13.8 8.8l2.4 2.4M16.2 8.8l-2.4 2.4" /><path d="M9 16.2c1.8-1.3 4.2-1.3 6 0" /></>
    ) : mood === "cool" ? (
      <><path d="M6.2 9.4h11.6l-.6 1.9c-.3.9-1.1 1.4-2 1.4h-1c-.9 0-1.6-.6-1.8-1.4L12 10.4l-.4.9c-.2.8-.9 1.4-1.8 1.4h-1c-.9 0-1.7-.5-2-1.4z" fill="currentColor" /><path d="M8.6 15.4c1.9 1.8 4.9 1.8 6.8 0" /></>
    ) : mood === "wow" ? (
      <><circle cx="9" cy="10" r=".9" fill="currentColor" /><circle cx="15" cy="10" r=".9" fill="currentColor" /><circle cx="12" cy="15.6" r="1.9" /></>
    ) : (
      <><circle cx="9" cy="10" r=".9" fill="currentColor" /><circle cx="15" cy="10" r=".9" fill="currentColor" /><path d="M8.6 14.4c1.9 1.9 4.9 1.9 6.8 0" /></>
    )}
  </svg>
);
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const ICON = {
  flag: "M5 21V4M5 4h11l-2.5 4L16 12H5",
  timer: "M10 2h4M12 14V9M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM19 6l1.5-1.5",
  soundOn: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13",
  soundOff: "M11 5 6 9H3v6h3l5 4zM16 9l6 6M22 9l-6 6",
  restart: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
};
/** 기록 → 00:00 (타이머 알약은 초 단위, 결과는 1/100초까지) */
const mmss = (ms: number) => {
  const sec = Math.floor(ms / 1000);
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
};

export default function MinesweeperGame() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [cells, setCells] = useState<number[]>(() => Array(MINE_CELLS).fill(UNOPENED));
  const [flags, setFlags] = useState<boolean[]>(() => Array(MINE_CELLS).fill(false));
  const [mines, setMines] = useState<number[]>([]);
  const [boom, setBoom] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [win, setWin] = useState<Win | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const [rankKey, setRankKey] = useState(0);
  const [best, setBest] = useState<number | null>(null);

  const phaseRef = useRef<Phase>("ready");
  const cellsRef = useRef(cells);
  const flagsRef = useRef(flags);
  const startAtRef = useRef(0); // 첫 클릭 시각 (0이면 아직 안 누름)
  const pendingRef = useRef<Set<number>>(new Set()); // 서버에 열어 달라고 보낸 칸
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const gameIdRef = useRef(0); // 다시 시작하면 늦게 온 응답을 버린다
  const pressRef = useRef<{ i: number; timer: number; long: boolean } | null>(null);

  const goPhase = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const putCells = (next: number[]) => { cellsRef.current = next; setCells(next); };
  const putFlags = (next: boolean[]) => { flagsRef.current = next; setFlags(next); };

  useEffect(() => {
    try { const on = localStorage.getItem(SOUND_KEY) !== "0"; setSound(on); setSoundEnabled(on); } catch { /* 무시 */ }
  }, []);
  const toggleSound = () => setSound(prev => {
    const on = !prev;
    setSoundEnabled(on);
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
    return on;
  });

  // 내 최고 기록 (아래 줄 'BEST'에 보여준다)
  useEffect(() => {
    fetch(`${API}?period=all`).then(r => (r.ok ? r.json() : null))
      .then(j => setBest(typeof j?.me?.timeMs === "number" ? j.me.timeMs : null)).catch(() => {});
  }, [rankKey]);

  // ---------- 시작 ----------
  const start = useCallback(async () => {
    if (phaseRef.current === "loading") return;
    unlockAudio();
    gameIdRef.current++;
    goPhase("loading");
    setError(""); setWin(null); setShowResult(false); setMines([]); setBoom(null); setElapsed(0); setBusy(false);
    putCells(Array(MINE_CELLS).fill(UNOPENED));
    putFlags(Array(MINE_CELLS).fill(false));
    startAtRef.current = 0;
    pendingRef.current = new Set();
    chainRef.current = Promise.resolve();
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json?.ok) { setError(json?.error ?? "시작하지 못했어요. 로그인 상태를 확인해 주세요."); goPhase("ready"); return; }
    sfx.go();
    goPhase("playing");
  }, []);

  // 시간 표시 (첫 클릭 뒤부터)
  useEffect(() => {
    if (phase !== "playing") return;
    const t = window.setInterval(() => { if (startAtRef.current) setElapsed(performance.now() - startAtRef.current); }, 50);
    return () => clearInterval(t);
  }, [phase]);

  // 지뢰를 밟으면 판을 잠깐 보여 준 뒤 결과 창
  useEffect(() => {
    if (phase !== "lost") return;
    const t = setTimeout(() => setShowResult(true), LOSE_REVEAL_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // ---------- 서버에 칸 열기 ----------
  const applyOpened = (opened: MineOpened[]) => {
    if (!opened.length) return;
    const next = cellsRef.current.slice();
    let fl: boolean[] | null = null;
    for (const [i, n] of opened) {
      next[i] = n;
      pendingRef.current.delete(i);
      if (flagsRef.current[i]) { fl ??= flagsRef.current.slice(); fl[i] = false; }
    }
    putCells(next);
    if (fl) putFlags(fl);
  };

  const requestOpen = (targets: number[]) => {
    if (!targets.length) return;
    const now = performance.now();
    if (!startAtRef.current) startAtRef.current = now;
    const t = Math.round(now - startAtRef.current);
    targets.forEach(i => pendingRef.current.add(i));
    const gameId = gameIdRef.current;
    sfx.move();
    setBusy(true);
    chainRef.current = chainRef.current.then(async () => {
      if (gameId !== gameIdRef.current || phaseRef.current !== "playing") return;
      const res = await fetch(API, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open", cells: targets, t }),
      }).catch(() => null);
      const json: OpenRes | null = await res?.json().catch(() => null);
      if (gameId !== gameIdRef.current) return;
      if (!json || (!res?.ok && !json.opened)) {
        targets.forEach(i => pendingRef.current.delete(i));
        setError(json?.error ?? "서버와 연결이 끊겼어요. 다시 시작해 주세요.");
        goPhase("lost"); setShowResult(true);
        return;
      }
      applyOpened(json.opened ?? []);
      if (json.boom !== undefined) {
        setBoom(json.boom); setMines(json.mines ?? []);
        setElapsed(t);
        sfx.gameOver();
        goPhase("lost");
        return;
      }
      if (json.mines) {
        // 다 열었다 (기록 저장 성공이면 win, 아니면 error)
        setMines(json.mines);
        setElapsed(t);
        if (json.win) { setWin(json.win); setRankKey(k => k + 1); sfx.finish(); } else setError(json.error ?? "기록 저장에 실패했어요.");
        goPhase("won"); setShowResult(true);
        return;
      }
      sfx.clear(Math.min(3, Math.ceil((json.opened?.length ?? 0) / 12)) || 1);
    }).finally(() => { if (gameId === gameIdRef.current) setBusy(false); });
  };

  const reveal = (i: number) => {
    if (cellsRef.current[i] !== UNOPENED || flagsRef.current[i] || pendingRef.current.has(i)) return;
    requestOpen([i]);
  };
  const chord = (i: number) => {
    const n = cellsRef.current[i];
    if (n <= 0) return;
    const around = mineNeighbors(i);
    if (around.filter(j => flagsRef.current[j]).length !== n) return;
    const targets = around.filter(j => cellsRef.current[j] === UNOPENED && !flagsRef.current[j] && !pendingRef.current.has(j));
    requestOpen(targets);
  };
  const toggleFlag = (i: number) => {
    if (cellsRef.current[i] !== UNOPENED || pendingRef.current.has(i)) return;
    const next = flagsRef.current.slice();
    next[i] = !next[i];
    putFlags(next);
    sfx.lock();
  };
  /** asFlag: 오른쪽 클릭 · 길게 누르기 */
  const act = (i: number, asFlag: boolean) => {
    if (phaseRef.current !== "playing") return;
    if (cellsRef.current[i] !== UNOPENED) { chord(i); return; }
    if (asFlag) toggleFlag(i); else reveal(i);
  };

  // ---------- 입력 ----------
  const cellOf = (e: React.PointerEvent | React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    return el ? Number(el.dataset.i) : -1;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    const i = cellOf(e);
    if (i < 0 || phaseRef.current !== "playing") return;
    if (e.button === 2) { act(i, true); return; }
    if (e.button !== 0) return;
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    const press = { i, timer: 0, long: false };
    if (e.pointerType !== "mouse") {
      press.timer = window.setTimeout(() => {
        press.long = true;
        act(i, true);
        try { navigator.vibrate?.(20); } catch { /* 무시 */ }
      }, LONG_PRESS_MS);
    }
    pressRef.current = press;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (!press) return;
    clearTimeout(press.timer);
    if (e.button !== 0 || press.long || cellOf(e) !== press.i) return;
    act(press.i, false);
  };
  const cancelPress = () => { if (pressRef.current) clearTimeout(pressRef.current.timer); pressRef.current = null; };

  // Esc 그만하기 · R 시작
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const ph = phaseRef.current;
      if (e.code === "Escape" && ph === "playing") { gameIdRef.current++; goPhase("ready"); return; }
      if (e.code === "KeyR" && !e.repeat && ph !== "loading" && ph !== "playing") { e.preventDefault(); start(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [start]);

  // ---------- 그리기 ----------
  const showBoard = phase !== "ready" && phase !== "loading";
  const flagCount = flags.reduce((n, f) => n + (f ? 1 : 0), 0);
  const mineSet = new Set(mines);
  const over = phase === "won" || phase === "lost";
  const mood = phase === "lost" ? "dead" : phase === "won" ? "cool" : busy ? "wow" : "smile";
  const minesLeft = showBoard ? MINE_COUNT - flagCount : MINE_COUNT;

  return (
    <div className={ui.page}>
      <div className={ui.layout}>
        <div className={ui.stageCol}>
          <section className={styles.shell} aria-label="지뢰찾기">
            {/* ---------- 제목 줄 ---------- */}
            <header className={styles.titleBar}>
              <span className={styles.titleIcon}><MineIcon color="currentColor" /></span>
              <h2>지뢰찾기</h2>
            </header>

            {/* ---------- 도구 줄: (빈칸) · 남은 지뢰 · 얼굴 · 시간 · 소리 ---------- */}
            <div className={styles.toolbar}>
              <span aria-hidden />
              <div className={styles.center}>
                <div className={`${styles.pill} ${styles.pillFlag}`} aria-label={`남은 지뢰 ${minesLeft}개`}>
                  <Ico d={ICON.flag} /><b>{String(Math.max(-99, minesLeft)).padStart(3, "0")}</b>
                </div>
                <button type="button" className={styles.face} onClick={start} disabled={phase === "loading"} aria-label="새 게임">
                  <Face mood={mood} />
                </button>
                <div className={styles.pill} aria-label="시간">
                  <Ico d={ICON.timer} /><b>{mmss(showBoard ? elapsed : 0)}</b>
                </div>
              </div>
              <div className={styles.side}>
                <button type="button" className={styles.iconBtn} onClick={toggleSound} aria-label={sound ? "소리 끄기" : "소리 켜기"} title={sound ? "소리 끄기" : "소리 켜기"}>
                  <Ico d={sound ? ICON.soundOn : ICON.soundOff} />
                </button>
              </div>
            </div>

            {/* ---------- 판 ---------- */}
            <div className={styles.field}>
              <div className={styles.boardWrap}>
                <div
                  className={`${styles.board} ${over ? styles.over : ""}`}
                  style={{ gridTemplateColumns: `repeat(${MINE_COLS}, minmax(0, 1fr))`, aspectRatio: `${MINE_COLS} / ${MINE_ROWS}` }}
                  role="grid" aria-label="지뢰찾기 판"
                  onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerLeave={cancelPress} onPointerCancel={cancelPress}
                  onContextMenu={e => e.preventDefault()}
                >
                  {cells.map((n, i) => {
                    const r = Math.floor(i / MINE_COLS), c = i % MINE_COLS;
                    const isMine = mineSet.has(i);
                    const open = n !== UNOPENED;
                    const cls = [
                      styles.cell,
                      open ? styles.open : "",
                      open && n > 0 ? styles[`n${n}`] : "",
                      pendingRef.current.has(i) ? styles.pending : "",
                      boom === i ? styles.boom : "",
                      over && flags[i] && !isMine && mines.length ? styles.wrongFlag : "",
                      over && isMine && !flags[i] && boom !== i && phase === "lost" ? styles.mineShown : "",
                    ].join(" ");
                    return (
                      <button key={i} type="button" data-i={i} className={cls} tabIndex={-1}
                              aria-label={open ? (n ? `숫자 ${n}` : "빈 칸") : flags[i] ? "깃발" : `${r + 1}행 ${c + 1}열`}>
                        <span className={styles.in}>
                          {open ? (n > 0 ? n : null)
                            : flags[i] ? <FlagIcon />
                            : over && isMine ? (phase === "won" ? <FlagIcon /> : <MineIcon />)
                            : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(phase === "ready" || phase === "loading") && (
                <div className={styles.overlay}>
                  <div className={styles.card}>
                    <span className={styles.cardIcon}><MineIcon color="currentColor" /></span>
                    <h3>지뢰찾기 중급</h3>
                    <ul className={styles.rules}>
                      <li>16×16 판에 지뢰 <b>{MINE_COUNT}개</b> · 숫자는 주변 8칸의 지뢰 수</li>
                      <li>첫 클릭은 항상 안전 · 첫 클릭부터 시간이 흘러요</li>
                      <li>오른쪽 클릭(폰은 길게 누르기)으로 깃발</li>
                      <li>숫자 칸을 누르면 주변을 한 번에 열어요</li>
                      <li>지뢰 아닌 칸을 <b>모두 열면</b> 그 시간이 기록</li>
                    </ul>
                    {error && <p className={styles.err}>{error}</p>}
                    <button className={styles.primary} onClick={start} disabled={phase === "loading"}>
                      {phase === "loading" ? "준비 중…" : "시작하기"}
                    </button>
                    <p className={styles.keys}><kbd>R</kbd> 새 게임 · <kbd>Esc</kbd> 그만하기</p>
                  </div>
                </div>
              )}

              {over && showResult && (
                <div className={`${styles.overlay} ${styles.peek}`}>
                  <div className={`${styles.card} ${styles.resultCard}`}>
                    {phase === "won" && win ? (
                      <>
                        {win.isNewBest && <div className={styles.newBest}>개인 신기록!</div>}
                        <div className={styles.resultLabel}>중급 클리어</div>
                        <div className={styles.resultTime}>{fmtRecord(win.timeMs)}</div>
                        <div className={styles.resultStats}>
                          <div><b>{win.clicks}</b><span>클릭</span></div>
                          <div><b>{fmtRecord(win.best)}</b><span>내 최고</span></div>
                          <div><b>{win.weekRank ? `${win.weekRank}위` : "-"}</b><span>이번 주</span></div>
                        </div>
                      </>
                    ) : phase === "won" ? (
                      <>
                        <div className={styles.resultLabel}>다 열었어요!</div>
                        <p className={styles.err}>{error}</p>
                      </>
                    ) : (
                      <>
                        <div className={styles.lostTitle}>쾅!</div>
                        <p className={styles.lostText}>{error || `${fmtRecord(elapsed)} 만에 지뢰를 밟았어요.`}</p>
                      </>
                    )}
                    <button className={styles.primary} onClick={start}>다시 하기</button>
                  </div>
                </div>
              )}
            </div>

            {/* ---------- 아래 줄: 새 게임 · 기록 (랭킹은 오른쪽 패널) ---------- */}
            <footer className={styles.footer}>
              <button type="button" className={styles.footBtn} onClick={start} disabled={phase === "loading"}>
                <Ico d={ICON.restart} size={16} />새 게임
              </button>
              <div className={styles.facts}>
                <span>최고 <b>{best !== null ? fmtRecord(best) : "-"}</b></span>
                <i aria-hidden />
                <span>판 <b>{MINE_COLS}×{MINE_ROWS}</b></span>
                <i aria-hidden />
                <span>지뢰 <b>{MINE_COUNT}</b></span>
              </div>
              <span aria-hidden />
            </footer>
          </section>
        </div>

        <TimeRankPanel api={API} refreshKey={rankKey} />
      </div>
    </div>
  );
}
