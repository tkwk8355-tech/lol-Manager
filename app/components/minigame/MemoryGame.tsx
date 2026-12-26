"use client";

// =============================================================
// 미니게임: 카드 짝 맞추기 (챔피언 카드 24장 · 12쌍)
// - 카드를 두 장씩 뒤집어 같은 챔피언을 찾는다. 첫 카드를 뒤집는 순간부터 다 맞출 때까지의 시간이 기록.
// - 카드 위치는 시작할 때 한 번에 받아서, 뒤집기 · 짝 판정 · 덮기를 화면에서 바로 처리한다 (핑 영향 없음).
// - 뒤집은 카드는 뒤에서 누른 순서대로 하나씩 서버에 알린다. 서버가 시간을 재고 확인해서 기록을 저장한다.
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
const FLIP_TIMEOUT_MS = 15_000; // 서버 답이 이보다 늦으면 끊긴 것으로 본다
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

/** 뒤집기 한 번을 서버에 알린다. 연결 실패 · 시간 초과면 status 0 */
const postFlip = async (index: number): Promise<{ status: number; json: FlipRes | null }> => {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), FLIP_TIMEOUT_MS);
  try {
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "flip", index }), signal: ctrl.signal });
    return { status: res.status, json: (await res.json().catch(() => null)) as FlipRes | null };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
};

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
  const doneRef = useRef(false); // 다 맞추면 화면 시계를 바로 멈추고, 답이 오면 서버가 잰 시간을 보여준다
  const doneMsRef = useRef(0); // 화면에서 잰 시간 (서버 답을 못 받았을 때만 결과로 쓴다)
  const flipsRef = useRef(0);
  const facesRef = useRef<string[]>([]); // 카드 24장의 챔피언 (자리 순서대로)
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
    const faces = json.faces as unknown;
    if (!Array.isArray(faces) || faces.length !== CARD_COUNT) { setError("카드를 받지 못했어요. 새로고침한 뒤 다시 시작해 주세요."); goPhase("ready"); return; }
    // 쓰이는 챔피언 그림 12장을 미리 받아서 그림까지 풀어 둔다.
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
    doneMsRef.current = 0;
    flipsRef.current = 0;
    facesRef.current = faces as string[];
    updateCards(() => freshCards());
    setElapsed(0); setFlips(0); setPairs(0);
    goPhase("playing");
  }, []);

  const closeCards = (list: number[]) => {
    updateCards(prev => prev.map((c, i) => (list.includes(i) && !c.matched ? { ...c, up: false } : c)));
  };

  // 서버와 이어 갈 수 없을 때. 다 맞춘 뒤라면 화면에서 잰 시간이라도 결과로 보여주고, 아니면 시작 화면으로 돌아간다.
  const fail = (message: string) => {
    gameIdRef.current++; // 줄 서 있던 이 판의 나머지 요청은 보내지 않는다
    clearCloseTimer();
    if (doneRef.current) {
      setResult({ timeMs: doneMsRef.current, flips: flipsRef.current, best: null, isNewBest: false, weekRank: null, saveError: `기록을 저장하지 못했어요. ${message}` });
      goPhase("result");
      return;
    }
    setError(message);
    goPhase("ready");
  };

  const flip = (i: number) => {
    if (phaseRef.current !== "playing" || doneRef.current) return;
    if (openRef.current.includes(i)) return;
    if (cardsRef.current[i].matched || cardsRef.current[i].up) return;
    // 틀린 두 장이 열려 있으면 바로 덮고 새 카드를 연다
    if (openRef.current.length === 2) { clearCloseTimer(); closeCards(openRef.current); openRef.current = []; }
    openRef.current.push(i);
    if (!firstAtRef.current) firstAtRef.current = performance.now();
    const face = facesRef.current[i];
    updateCards(prev => prev.map((c, k) => (k === i ? { ...c, face, up: true } : c)));
    flipsRef.current++;
    setFlips(flipsRef.current);
    sfx.rotate();

    if (openRef.current.length === 2) {
      const pair = openRef.current.slice();
      if (facesRef.current[pair[0]] === facesRef.current[pair[1]]) {
        openRef.current = [];
        updateCards(prev => prev.map((c, k) => (pair.includes(k) ? { ...c, matched: true } : c)));
        setPairs(cardsRef.current.filter(c => c.matched).length / 2);
        if (cardsRef.current.every(c => c.matched)) {
          doneRef.current = true;
          doneMsRef.current = Math.round(performance.now() - firstAtRef.current);
          setElapsed(doneMsRef.current);
          sfx.finish();
        } else sfx.clear(1);
      } else {
        // 틀렸다: 잠깐 보여 주고 덮는다 (그 사이 다른 카드를 누르면 바로 덮임)
        sfx.lock();
        clearCloseTimer();
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          closeCards(pair);
          openRef.current = [];
        }, MISMATCH_SHOW_MS);
      }
    }
    sendFlip(i, doneRef.current);
  };

  // 뒤집기를 서버에 알린다 (누른 순서대로 하나씩). 답은 실패 처리와 마지막 결과에만 쓴다.
  const sendFlip = (i: number, last: boolean) => {
    const gameId = gameIdRef.current;
    const face = facesRef.current[i];
    queueRef.current = queueRef.current.then(async () => {
      if (gameId !== gameIdRef.current) return;
      const { status, json } = await postFlip(i);
      if (gameId !== gameIdRef.current) return;
      // 이미 열린 · 맞춘 카드라는 거절은 판을 끊지 않는다. 마지막 카드라면 결과를 못 받으므로 아래에서 실패로 처리
      if (status === 409 && !last && !json?.error?.includes("끝난")) return;
      if (status !== 200 || !json) { fail(json?.error ?? "연결이 끊겼어요. 다시 시작해 주세요."); return; }
      if (json.face !== face || (last && (!json.done || json.timeMs === null))) {
        fail("서버의 판과 달라졌어요. 다른 창에서 새 판을 시작했는지 확인하고 다시 시작해 주세요.");
        return;
      }
      if (!last || json.timeMs === null) return;
      setElapsed(json.timeMs);
      const r = json.record;
      setResult({
        timeMs: json.timeMs, flips: json.flips,
        best: r?.best ?? null, isNewBest: r?.isNewBest ?? false, weekRank: r?.weekRank ?? null,
        saveError: json.recordError,
      });
      window.setTimeout(() => { if (gameId === gameIdRef.current) goPhase("result"); }, 450);
      setRankKey(k => k + 1);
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
