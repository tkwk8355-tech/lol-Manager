"use client";

// =============================================================
// 미니게임: 카드 짝 맞추기 (챔피언 카드 24장 · 12쌍)
// - 카드를 두 장씩 뒤집어 같은 챔피언을 찾는다. 첫 카드를 뒤집는 순간부터 다 맞출 때까지의 시간이 기록.
// - 카드 위치는 서버만 알고, 뒤집을 때마다 서버에 물어본다. 요청은 누른 순서대로 하나씩 보낸다.
//   (뒤집는 애니메이션이 도는 동안 응답이 와서 기다리는 느낌은 거의 없다)
// - 틀린 두 장은 0.7초 뒤 덮이고, 그 전에 다른 카드를 누르면 바로 덮인다 (서버 규칙과 같음)
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ui from "./AimGame.module.css";
import styles from "./MemoryGame.module.css";
import TimeRankPanel, { fmtRecord } from "./TimeRankPanel";
import { championImg } from "@/lib/championPool";
import { setSoundEnabled, sfx, unlockAudio } from "./tetrisSound";

const API = "/api/minigame/memory";
const CARD_COUNT = 24;
const MISMATCH_SHOW_MS = 700;
const SOUND_KEY = "memory-sound";

type Phase = "ready" | "loading" | "playing" | "result";
type Card = { face: string | null; up: boolean; matched: boolean };
type FlipRes = {
  face: string; closed: [number, number] | null; matched: [number, number] | null;
  flips: number; done: boolean; timeMs: number | null;
  record?: { timeMs: number; best: number; isNewBest: boolean; weekRank: number | null; flips: number };
  recordError?: string;
  error?: string;
};
type Result = { timeMs: number; flips: number; best: number | null; isNewBest: boolean; weekRank: number | null; saveError?: string };

const freshCards = (): Card[] => Array.from({ length: CARD_COUNT }, () => ({ face: null, up: false, matched: false }));

export default function MemoryGame() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [cards, setCards] = useState<Card[]>(freshCards);
  const [elapsed, setElapsed] = useState(0);
  const [flips, setFlips] = useState(0);
  const [pairs, setPairs] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [sound, setSound] = useState(true);
  const [rankKey, setRankKey] = useState(0);

  const phaseRef = useRef<Phase>("ready");
  const cardsRef = useRef<Card[]>(cards); // 바로 읽어야 해서 화면 상태와 같이 고친다
  const updateCards = (fn: (prev: Card[]) => Card[]) => { cardsRef.current = fn(cardsRef.current); setCards(cardsRef.current); };
  const openRef = useRef<number[]>([]); // 화면에서 열려 있는(아직 짝이 안 된) 카드
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const closeTimerRef = useRef<number | null>(null);
  const firstAtRef = useRef(0);
  const doneRef = useRef(false); // 끝나면 화면 시계를 멈추고 서버가 잰 시간을 보여준다
  const gameIdRef = useRef(0); // 다시 시작하면 이전 판의 늦은 응답은 무시
  const preloadRef = useRef<HTMLImageElement[]>([]);

  const goPhase = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const clearCloseTimer = () => { if (closeTimerRef.current !== null) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; } };

  useEffect(() => {
    try { const on = localStorage.getItem(SOUND_KEY) !== "0"; setSound(on); setSoundEnabled(on); } catch { /* 무시 */ }
    return () => clearCloseTimer();
  }, []);
  const toggleSound = () => setSound(prev => {
    const on = !prev;
    setSoundEnabled(on);
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
    return on;
  });

  // 시간 표시
  useEffect(() => {
    if (phase !== "playing") return;
    const t = window.setInterval(() => { if (firstAtRef.current && !doneRef.current) setElapsed(performance.now() - firstAtRef.current); }, 50);
    return () => clearInterval(t);
  }, [phase]);

  const start = useCallback(async () => {
    if (phaseRef.current === "loading") return;
    unlockAudio();
    clearCloseTimer();
    gameIdRef.current++;
    goPhase("loading");
    setError(""); setResult(null);
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json) { setError(json?.error ?? "시작하지 못했어요. 로그인 상태를 확인해 주세요."); goPhase("ready"); return; }
    // 쓰이는 챔피언 그림 12장을 미리 받아서 그림까지 풀어 둔다 (위치는 모름).
    // 다 될 때까지(최대 2초) 기다렸다가 시작해서, 뒤집는 순간 그림이 바로 뜬다.
    const imgs = ((json.preload ?? []) as string[]).map(name => { const img = new Image(); img.decoding = "async"; img.src = championImg(name); return img; });
    preloadRef.current = imgs; // 다시 시작할 때까지 들고 있어서 브라우저가 풀어 둔 그림을 버리지 않게
    await Promise.race([
      Promise.all(imgs.map(img => img.decode().catch(() => {}))),
      new Promise(r => setTimeout(r, 2000)),
    ]);
    if ((phaseRef.current as Phase) !== "loading") return; // 기다리는 사이 다른 판을 시작했으면 그만
    openRef.current = [];
    queueRef.current = Promise.resolve();
    firstAtRef.current = 0;
    doneRef.current = false;
    updateCards(() => freshCards());
    setElapsed(0); setFlips(0); setPairs(0);
    goPhase("playing");
  }, []);

  const closeCards = (list: number[]) => {
    updateCards(prev => prev.map((c, i) => (list.includes(i) && !c.matched ? { ...c, up: false } : c)));
  };

  const fail = (message: string) => {
    clearCloseTimer();
    setError(message);
    goPhase("ready");
  };

  const flip = (i: number) => {
    if (phaseRef.current !== "playing") return;
    const open = openRef.current;
    if (open.includes(i)) return;
    if (cardsRef.current[i].matched || cardsRef.current[i].up) return;
    // 틀린 두 장이 열려 있으면 바로 덮고 새 카드를 연다
    if (open.length === 2) { clearCloseTimer(); closeCards(open); openRef.current = []; }
    openRef.current.push(i);
    if (!firstAtRef.current) firstAtRef.current = performance.now();
    updateCards(prev => prev.map((c, k) => (k === i ? { ...c, up: true } : c)));
    sfx.rotate();

    const gameId = gameIdRef.current;
    queueRef.current = queueRef.current.then(async () => {
      if (gameId !== gameIdRef.current) return;
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "flip", index: i }) }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as FlipRes | null;
      if (gameId !== gameIdRef.current) return;
      if (res?.status === 409 && json?.error && !json.error.includes("끝난")) {
        // 이미 열린 · 맞춘 카드라는 거절: 판은 그대로 두고 이 카드만 되돌린다 (재시작하지 않음)
        openRef.current = openRef.current.filter(k => k !== i);
        updateCards(prev => prev.map((c, k) => (k === i && !c.matched ? { ...c, up: false } : c)));
        return;
      }
      if (!res?.ok || !json) { fail(json?.error ?? "연결이 끊겼어요. 다시 시작해 주세요."); return; }
      setFlips(json.flips);
      updateCards(prev => prev.map((c, k) => (k === i ? { ...c, face: json.face } : c)));
      if (json.matched) {
        const [a, b] = json.matched;
        openRef.current = openRef.current.filter(k => k !== a && k !== b);
        updateCards(prev => prev.map((c, k) => (k === a || k === b ? { ...c, up: true, matched: true } : c)));
        setPairs(p => p + 1);
        if (!json.done) sfx.clear(1);
      } else if (openRef.current.length === 2 && openRef.current[1] === i) {
        // 틀렸다: 잠깐 보여 주고 덮는다 (그 사이 다른 카드를 누르면 바로 덮임)
        sfx.lock();
        const pair = openRef.current.slice();
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          if (openRef.current.length === 2 && openRef.current[0] === pair[0] && openRef.current[1] === pair[1]) {
            closeCards(pair);
            openRef.current = [];
          }
        }, MISMATCH_SHOW_MS);
      }
      if (json.done && json.timeMs !== null) {
        doneRef.current = true;
        clearCloseTimer();
        setElapsed(json.timeMs);
        sfx.finish();
        const r = json.record;
        setResult({
          timeMs: json.timeMs, flips: json.flips,
          best: r?.best ?? null, isNewBest: r?.isNewBest ?? false, weekRank: r?.weekRank ?? null,
          saveError: json.recordError,
        });
        window.setTimeout(() => { if (gameId === gameIdRef.current) goPhase("result"); }, 450);
        setRankKey(k => k + 1);
      }
    });
  };

  // R: 시작 / 다시 하기
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.code === "KeyR" && !e.repeat && (phaseRef.current === "ready" || phaseRef.current === "result")) { e.preventDefault(); start(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [start]);

  const accuracy = result && result.flips > 0 ? Math.round((CARD_COUNT / result.flips) * 100) : 0;

  return (
    <div className={ui.page}>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>🃏 카드 짝 맞추기</h2>
          <p className={ui.sub}>챔피언 카드 24장 중 같은 챔피언 두 장을 찾아 뒤집으세요. 12쌍을 다 맞추는 시간이 짧을수록 순위가 올라가요. (폰에서도 돼요)</p>
        </div>
        <button className={ui.soundBtn} onClick={toggleSound} aria-label={sound ? "소리 끄기" : "소리 켜기"}>
          {sound ? "🔊 소리 켜짐" : "🔇 소리 꺼짐"}
        </button>
      </div>

      <div className={ui.layout}>
        <div className={ui.stageCol}>
          <div className={`${ui.stage} ${styles.stage}`}>
            <div className={styles.hud}>
              <div><span>시간</span><b>{fmtRecord(phase === "ready" || phase === "loading" ? 0 : elapsed)}</b></div>
              <div><span>짝</span><b>{pairs} / 12</b></div>
              <div><span>뒤집기</span><b>{flips}</b></div>
            </div>
            <div className={styles.grid}>
              {cards.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className={`${styles.card} ${c.up ? styles.up : ""} ${c.matched ? styles.matched : ""}`}
                  onPointerDown={e => { if (e.button === 0) { e.preventDefault(); flip(i); } }}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(i); } }}
                  disabled={phase !== "playing"}
                  aria-label={c.up && c.face ? c.face : `카드 ${i + 1}`}
                >
                  <span className={styles.inner}>
                    <span className={styles.back} />
                    <span className={styles.front}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {c.face && <img src={championImg(c.face)} alt="" draggable={false} />}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {phase === "playing" && !firstAtRef.current && <div className={styles.tip}>아무 카드나 뒤집으면 시간이 시작돼요</div>}

            {(phase === "ready" || phase === "loading") && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  <div className={ui.bigIcon}>🃏</div>
                  <h3>카드 짝 맞추기</h3>
                  <ul className={ui.rules}>
                    <li>카드를 두 장씩 뒤집어 같은 챔피언을 찾아요</li>
                    <li>틀리면 잠깐 보였다가 다시 덮여요</li>
                    <li><b>12쌍</b>을 다 맞추면 끝 · 첫 카드를 뒤집는 순간부터 시간이 가요</li>
                  </ul>
                  {error && <p className={ui.errorText}>{error}</p>}
                  <button className={`btn-primary ${ui.startBtn}`} onClick={start} disabled={phase === "loading"}>
                    {phase === "loading" ? "준비 중…" : "시작하기"}
                  </button>
                  <p className={styles.hint}><kbd>R</kbd> 시작</p>
                </div>
              </div>
            )}

            {phase === "result" && result && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  {result.isNewBest && <div className={ui.newBest}>🎉 개인 신기록!</div>}
                  <div className={ui.scoreLabel}>기록</div>
                  <div className={`${ui.score} ${styles.score}`}>{fmtRecord(result.timeMs)}</div>
                  <div className={ui.stats}>
                    <div><b>{result.flips}</b><span>뒤집기</span></div>
                    <div><b>{accuracy}%</b><span>정확도</span></div>
                    <div><b>{result.best !== null ? fmtRecord(result.best) : "-"}</b><span>내 최고</span></div>
                  </div>
                  <div className={ui.meta}>{result.saveError ?? (result.weekRank ? `이번 주 ${result.weekRank}위` : " ")}</div>
                  <button className={`btn-primary ${ui.startBtn}`} onClick={start}>다시 하기</button>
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
