"use client";

// =============================================================
// 미니게임: 틀린그림 찾기 (그림 3장 · 그림마다 최대 5군데 · 클리어 시간 기록)
// - 왼쪽(원본)과 오른쪽 그림에서 다른 곳을 찾아 누른다. 어느 쪽 그림을 눌러도 된다.
// - 헛클릭 기회는 연필 5자루. 5번째 헛클릭이면 사망(기록 없음). 3장을 다 클리어한 시간이 기록 (짧을수록 위)
// - 그림은 public/spot 의 그림 파일 (목록 · 정답은 lib/spotPhotos.ts). 서버가 준 시드로 3장을 고른다.
//   그림마다 다른 곳 수가 다르고, 최대 5군데를 찾으면 라운드 통과. 끝나면 클릭 기록을 보내 서버가 다시 따라가 확인.
// - 세로로 긴 화면(폰)에서는 두 그림을 위아래로 놓는다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ui from "./AimGame.module.css";
import styles from "./SpotGame.module.css";
import TimeRankPanel, { fmtRecord } from "./TimeRankPanel";
import {
  SPOT_COUNTDOWN_MS, SPOT_MAX_FIND, SPOT_MAX_MISS, SPOT_ROUNDS,
  hitBox, inFoundBox, makePhotoRound, type SpotPhotoRound,
} from "@/lib/spotShared";
import { setSoundEnabled, sfx, unlockAudio } from "./tetrisSound";

const API = "/api/minigame/spot";
const SOUND_KEY = "spot-sound";
const BETWEEN_MS = 1_100; // 라운드 사이 '찾았다!' 보여주는 시간 (모두 같음, 시간에 포함)
const MARK_MS = 700;
const IMG_WAIT_MS = 6_000; // 첫 그림을 이만큼까지 기다렸다가 카운트다운

const picSrc = (id: string, side: 0 | 1) => `/spot/${id}${side === 0 ? "a" : "b"}.webp`;
const loadImg = (src: string) => new Promise<void>(res => {
  const im = new Image();
  im.onload = () => res(); im.onerror = () => res();
  im.src = src;
});

type Phase = "ready" | "loading" | "countdown" | "playing" | "between" | "submitting" | "result" | "dead";
type Mark = { id: number; x: number; y: number };
type Result = { timeMs: number; best: number; isNewBest: boolean; weekRank: number | null; misses: number };

/** 헛클릭 기회 연필 (used = 이미 쓴 연필) */
const Pencil = ({ used }: { used: boolean }) => (
  <svg className={used ? styles.used : ""} viewBox="0 0 24 24" aria-hidden>
    <g transform="rotate(45 12 12)">
      <rect x="9" y="1.5" width="6" height="3.2" rx="1" fill="#f28b9b" />
      <rect x="9" y="4.7" width="6" height="1.6" fill="#c9ccd3" />
      <rect x="9" y="6.3" width="6" height="10.2" fill="#ffd666" />
      <rect x="11.2" y="6.3" width="1.6" height="10.2" fill="#f5b83d" />
      <path d="M9 16.5 L15 16.5 L12 22 Z" fill="#f1d7b0" />
      <path d="M11 20.2 L13 20.2 L12 22 Z" fill="#333" />
    </g>
  </svg>
);

type Game = {
  seed: number;
  round: number;
  data: SpotPhotoRound;
  found: Set<number>;
  clicks: [number, number][][];
  misses: number;
  startAt: number;
};

export default function SpotGame() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [, setTick] = useState(0);
  const [countN, setCountN] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [sound, setSound] = useState(true);
  const [rankKey, setRankKey] = useState(0);

  const phaseRef = useRef<Phase>("ready");
  const gameRef = useRef<Game | null>(null);
  const idRef = useRef(0);
  const goPhase = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const rerender = () => setTick(t => t + 1);

  useEffect(() => {
    try { const on = localStorage.getItem(SOUND_KEY) !== "0"; setSound(on); setSoundEnabled(on); } catch { /* 무시 */ }
  }, []);
  const toggleSound = () => setSound(prev => {
    const on = !prev;
    setSoundEnabled(on);
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
    return on;
  });

  const start = useCallback(async () => {
    if (phaseRef.current === "loading" || phaseRef.current === "submitting") return;
    unlockAudio();
    goPhase("loading");
    setError(""); setResult(null); setMarks([]);
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || typeof json?.seed !== "number") { setError(json?.error ?? "시작하지 못했어요. 로그인 상태를 확인해 주세요."); goPhase("ready"); return; }
    const seed = json.seed as number;
    // 라운드 그림을 미리 받아 둔다 (첫 라운드는 다 받을 때까지 잠깐 기다림)
    const srcs = Array.from({ length: SPOT_ROUNDS }, (_, r) => makePhotoRound(seed, r).photo.id).flatMap(id => [picSrc(id, 0), picSrc(id, 1)]);
    const first = Promise.all(srcs.slice(0, 2).map(loadImg));
    srcs.slice(2).forEach(src => { void loadImg(src); });
    await Promise.race([first, new Promise(r => setTimeout(r, IMG_WAIT_MS))]);
    gameRef.current = { seed, round: 0, data: makePhotoRound(seed, 0), found: new Set(), clicks: [[]], misses: 0, startAt: 0 };
    setElapsed(0);
    goPhase("countdown");
  }, []);

  // 카운트다운
  useEffect(() => {
    if (phase !== "countdown") return;
    const began = performance.now();
    let last = 0;
    const t = window.setInterval(() => {
      const left = SPOT_COUNTDOWN_MS - (performance.now() - began);
      const n = Math.max(1, Math.ceil(left / (SPOT_COUNTDOWN_MS / 3)));
      if (left <= 0) {
        clearInterval(t);
        const g = gameRef.current;
        if (!g) return;
        g.startAt = performance.now();
        sfx.go();
        goPhase("playing");
        return;
      }
      if (n !== last) { last = n; setCountN(n); sfx.count(); }
    }, 30);
    return () => clearInterval(t);
  }, [phase]);

  // 시간 표시
  useEffect(() => {
    if (phase !== "playing" && phase !== "between") return;
    const t = window.setInterval(() => { const g = gameRef.current; if (g?.startAt) setElapsed(performance.now() - g.startAt); }, 50);
    return () => clearInterval(t);
  }, [phase]);

  const finish = async (g: Game) => {
    const timeMs = Math.round(performance.now() - g.startAt);
    setElapsed(timeMs);
    goPhase("submitting");
    sfx.finish();
    const res = await fetch(API, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit", timeMs, rounds: g.clicks }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json) { setError(json?.error ?? "기록 저장에 실패했어요."); goPhase("result"); return; }
    setResult(json);
    goPhase("result");
    setRankKey(k => k + 1);
  };

  const press = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gameRef.current;
    if (!g || phaseRef.current !== "playing" || e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const { w, h } = g.data.photo;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * w * 10) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * h * 10) / 10;
    const hit = hitBox(g.data.diffs, g.found, x, y);
    if (hit < 0 && inFoundBox(g.data.diffs, g.found, x, y)) return; // 이미 찾은 곳은 다시 눌러도 헛클릭 아님
    g.clicks[g.round].push([x, y]);
    if (hit < 0) {
      g.misses++;
      const id = ++idRef.current;
      setMarks(m => [...m, { id, x, y }]);
      setTimeout(() => setMarks(m => m.filter(k => k.id !== id)), MARK_MS);
      sfx.lock();
      if (g.misses >= SPOT_MAX_MISS) { // 연필을 다 썼다 → 사망 (기록 없음)
        setElapsed(performance.now() - g.startAt);
        goPhase("dead");
        return;
      }
      rerender();
      return;
    }
    g.found.add(hit);
    if (g.found.size < g.data.need) { sfx.clear(1); rerender(); return; }
    // 라운드 끝
    if (g.round + 1 >= SPOT_ROUNDS) { rerender(); finish(g); return; }
    sfx.clear(4);
    goPhase("between");
    setTimeout(() => {
      if (gameRef.current !== g) return;
      g.round++;
      g.data = makePhotoRound(g.seed, g.round);
      g.found = new Set();
      g.clicks.push([]);
      setMarks([]);
      goPhase("playing");
    }, BETWEEN_MS);
  };

  // Esc 그만하기 · R 시작
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const ph = phaseRef.current;
      if (e.code === "Escape" && (ph === "playing" || ph === "countdown" || ph === "between")) { gameRef.current = null; goPhase("ready"); return; }
      if (e.code === "KeyR" && !e.repeat && (ph === "ready" || ph === "result" || ph === "dead")) { e.preventDefault(); start(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [start]);

  const g = gameRef.current;
  const round = g?.round ?? 0;
  const foundCount = g?.found.size ?? 0;
  const misses = g?.misses ?? 0;
  const live = phase === "playing" || phase === "between" || phase === "submitting" || phase === "result" || phase === "dead";
  const shownTime = live ? elapsed : 0;
  const pencilsLeft = SPOT_MAX_MISS - misses;
  const hidden = !live;
  const need = g?.data.need ?? SPOT_MAX_FIND;
  const pw = g?.data.photo.w ?? 4;
  const ph = g?.data.photo.h ?? 3;
  const k = pw / 600; // 표시 크기 (그림 폭 600 기준)
  const ring = (d: { x: number; y: number; w: number; h: number }, key: string, cls = styles.found) => (
    <ellipse key={key} className={cls} cx={d.x} cy={d.y} rx={Math.max(d.w / 2, 22) + 6} ry={Math.max(d.h / 2, 22) + 6} strokeWidth={4 * k} />
  );

  const overlay = (
    <svg className={styles.marks} viewBox={`0 0 ${pw} ${ph}`} aria-hidden>
      {g && [...g.found].map(i => ring(g.data.diffs[i], `${round}-${i}`))}
      {phase === "result" && g && g.data.diffs.map((d, i) => (g.found.has(i) ? null : ring(d, `m${i}`)))}
      {phase === "dead" && g && g.data.diffs.map((d, i) => (g.found.has(i) ? null : ring(d, `a${i}`, styles.answer)))}
      {marks.map(m => (
        <g key={m.id} className={styles.miss} transform={`translate(${m.x} ${m.y}) scale(${k})`}>
          <path d="M-11 -11 L11 11 M11 -11 L-11 11" />
          <text y={-18}>헛클릭</text>
        </g>
      ))}
    </svg>
  );

  return (
    <div className={ui.page}>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>🔍 틀린그림 찾기</h2>
          <p className={ui.sub}>두 그림에서 다른 곳을 찾아 누르세요. 그림 3장을 모두 클리어한 시간이 짧을수록 순위가 올라가요. 헛클릭 5번이면 사망! (폰에서도 돼요)</p>
        </div>
        <button className={ui.soundBtn} onClick={toggleSound} aria-label={sound ? "소리 끄기" : "소리 켜기"}>
          {sound ? "🔊 소리 켜짐" : "🔇 소리 꺼짐"}
        </button>
      </div>

      <div className={ui.layout}>
        <div className={ui.stageCol}>
          <div className={`${ui.stage} ${styles.stage}`}>
            <div className={styles.hud}>
              <div className={styles.rounds}>
                <span>그림</span>
                {Array.from({ length: SPOT_ROUNDS }, (_, r) => (
                  <i key={r} className={r < round || phase === "result" || phase === "submitting" ? styles.done : r === round && live ? styles.now : ""}>{r + 1}</i>
                ))}
              </div>
              <div className={styles.leftBox}>
                <span>남은 곳</span>
                <b>{live ? need - Math.min(foundCount, need) : need} / {need}</b>
                <div className={styles.found5}>
                  {Array.from({ length: need }, (_, n) => <i key={n} className={live && n < foundCount ? styles.on : ""} />)}
                </div>
              </div>
              <div className={styles.hudRight}>
                <div className={`${styles.penBox} ${misses >= SPOT_MAX_MISS - 1 ? styles.danger : misses >= SPOT_MAX_MISS - 2 ? styles.warn : ""}`} title={`헛클릭 기회 ${pencilsLeft}번 남음`}>
                  <span>남은 기회</span>
                  <div className={styles.pencils}>
                    {Array.from({ length: SPOT_MAX_MISS }, (_, n) => <Pencil key={n} used={n >= pencilsLeft} />)}
                  </div>
                </div>
                <div><span>시간</span><b>{fmtRecord(shownTime)}</b></div>
              </div>
            </div>

            <div className={styles.pair}>
              {(["원본", "찾기"] as const).map((label, side) => (
                <div key={label} className={styles.pic} style={{ aspectRatio: `${pw} / ${ph}` }} onPointerDown={press}>
                  {g && <img src={picSrc(g.data.photo.id, side as 0 | 1)} alt="" draggable={false} className={hidden ? styles.hiddenPic : ""} />}
                  {overlay}
                  <span className={styles.tag}>{side === 0 ? "A" : "B"}</span>
                  {phase === "countdown" && <div key={countN} className={styles.count}>{countN}</div>}
                  {phase === "between" && <div className={styles.banner}>{round + 1}번째 그림 클리어!</div>}
                </div>
              ))}
            </div>

            {(phase === "ready" || phase === "loading") && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  <div className={ui.bigIcon}>🔍</div>
                  <h3>틀린그림 찾기</h3>
                  <ul className={ui.rules}>
                    <li>두 그림에서 다른 곳을 찾아 눌러요 (어느 쪽 그림이든 OK)</li>
                    <li>그림마다 다른 곳 수가 달라요 · 그림마다 <b>최대 5군데</b> 찾으면 통과</li>
                    <li><b>그림 3장</b>을 다 클리어한 시간이 기록</li>
                    <li>헛클릭 기회는 연필 <b>5자루</b> · 다 쓰면 <b>사망</b> (기록 없음)</li>
                  </ul>
                  {error && <p className={ui.errorText}>{error}</p>}
                  <button className={`btn-primary ${ui.startBtn}`} onClick={start} disabled={phase === "loading"}>
                    {phase === "loading" ? "준비 중…" : "시작하기"}
                  </button>
                  <p className={styles.hint}><kbd>R</kbd> 시작 · 게임 중 <kbd>Esc</kbd> 그만하기</p>
                </div>
              </div>
            )}

            {phase === "dead" && (
              <div className={`${ui.overlay} ${styles.resultOverlay} ${styles.deadOverlay}`}>
                <div className={`${ui.card} ${styles.deadCard}`}>
                  <div className={styles.skull}>💀</div>
                  <h3>사망! 연필을 다 썼어요</h3>
                  <p className={styles.deadSub}>기록은 남지 않아요. 노란 점선이 못 찾은 곳이에요.</p>
                  <div className={`${ui.stats} ${styles.stats2}`}>
                    <div><b>{round} / {SPOT_ROUNDS}</b><span>클리어한 그림</span></div>
                    <div><b>{fmtRecord(shownTime)}</b><span>버틴 시간</span></div>
                  </div>
                  <button className={`btn-primary ${ui.startBtn}`} onClick={start}>다시 하기</button>
                </div>
              </div>
            )}

            {(phase === "submitting" || phase === "result") && (
              <div className={`${ui.overlay} ${styles.resultOverlay}`}>
                <div className={ui.card}>
                  {phase === "submitting" ? (
                    <div className={ui.saving}>기록 확인 중…</div>
                  ) : result ? (
                    <>
                      {result.isNewBest && <div className={ui.newBest}>🎉 개인 신기록!</div>}
                      <div className={ui.scoreLabel}>그림 3장 클리어</div>
                      <div className={`${ui.score} ${styles.score}`}>{fmtRecord(result.timeMs)}</div>
                      <div className={`${ui.stats} ${styles.stats2}`}>
                        <div><b>{SPOT_MAX_MISS - result.misses} / {SPOT_MAX_MISS}</b><span>남은 연필</span></div>
                        <div><b>{fmtRecord(result.best)}</b><span>내 최고</span></div>
                      </div>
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
