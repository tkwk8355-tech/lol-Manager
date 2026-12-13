"use client";

// =============================================================
// 미니게임: 블록블라스트 (점수 랭킹 · 폰 가능)
// - 8 × 8 판에 아래 블록 3개를 끌어다 놓는다. 가로 · 세로 줄이 꽉 차면 사라지고 점수.
//   줄을 연달아 지우면 콤보(×2, ×3 …), 판을 다 비우면 퍼펙트 +300. 놓을 곳이 없으면 게임 오버.
// - 조작: 블록을 끌어다 놓기 (마우스 · 터치). 또는 블록을 눌러 고르고 판을 눌러 놓기.
//   키보드: 1 · 2 · 3 고르기 → 방향키로 옮기기 → Space/Enter 놓기, Esc 취소.
// - 놓은 [칸, x, y] 기록을 서버에 보내면 서버가 같은 시드로 다시 돌려 점수를 확인한다 (lib/blockblastShared.ts).
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ProfileName from "../ProfileName";
import styles from "./BlockBlastGame.module.css";
import { WeeklyRewardFooter, useRankPreview } from "./RankPreview";
import rp from "./RankPreview.module.css";
import {
  BB_COLORS, BB_PIECES, BB_SIZE, COMBO_KEEP, PERFECT_BONUS, TRAY, canPlace, createBb, fitsAnywhere, linePoints, linesIfPlaced, placeBb,
  type BbMove, type BbState,
} from "@/lib/blockblastShared";

const API = "/api/minigame/blockblast";
const SOUND_KEY = "blockblast-sound";
const TOUCH_LIFT = 1.6; // 터치로 끌 때 손가락에 안 가리게 블록을 칸 몇 개만큼 위로 띄우나
const FLASH_MS = 420;

type Phase = "idle" | "playing" | "over";
type RankRow = { userId: number; nickname: string; score: number };
type Result = { score: number; best: number; isNewBest: boolean; weekRank: number | null } | { error: string; retry?: boolean };
type Snap = { board: number[]; tray: (number | null)[]; score: number; combo: number; sinceClear: number; over: boolean; lines: number };
type Drag = { slot: number; pointerId: number; touch: boolean; x: number; y: number; moved: boolean; sx: number; sy: number };
type Flash = { cells: { i: number; color: number }[]; at: number };
type Pop = { id: number; text: string; big: boolean };

const snapOf = (s: BbState): Snap => ({ board: s.board.slice(), tray: s.tray.slice(), score: s.score, combo: s.combo, sinceClear: s.sinceClear, over: s.over, lines: s.lines });

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const ctxA = () => (audioCtx ??= new AudioContext());
const tone = (f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0) => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), gn = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* 소리 못 내도 게임은 계속 */ }
};
const sfx = {
  pick: () => tone(520, 640, 0.06, 0.05, "triangle"),
  place: () => tone(300, 180, 0.09, 0.12, "triangle"),
  clear: (n: number, combo: number) => {
    const base = 520 + Math.min(combo, 8) * 60;
    for (let i = 0; i < Math.min(n + 1, 5); i++) tone(base * Math.pow(1.26, i), base * Math.pow(1.26, i) * 1.02, 0.16, 0.08, "sine", i * 0.06);
  },
  perfect: () => [0, 4, 7, 12].forEach((k, i) => tone(523 * Math.pow(2, k / 12), 523 * Math.pow(2, k / 12), 0.25, 0.09, "triangle", i * 0.09)),
  over: () => { tone(330, 110, 0.5, 0.12, "sawtooth"); tone(220, 70, 0.6, 0.08, "sine", 0.1); },
};

// ------------------------------ 블록 그리기 ------------------------------

function PieceView({ id, cell, dim }: { id: number; cell: number; dim?: boolean }) {
  const p = BB_PIECES[id];
  return (
    <div className={`${styles.piece} ${dim ? styles.dimPiece : ""}`} style={{ width: p.w * cell, height: p.h * cell }}>
      {p.cells.map(([x, y], k) => (
        <i key={k} className={styles.block} style={{ left: x * cell, top: y * cell, width: cell, height: cell, ["--c" as string]: BB_COLORS[p.color] }} />
      ))}
    </div>
  );
}

// ------------------------------ 메인 ------------------------------

export default function BlockBlastGame() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [snap, setSnap] = useState<Snap | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [ranking, setRanking] = useState<RankRow[]>([]);
  const [me, setMe] = useState<(RankRow & { rank: number }) | null>(null);
  const { shown: shownRank, more: rankMore } = useRankPreview(ranking, "week");
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null); // 고른 블록 놓을 자리 (왼쪽 위 칸)
  const [flash, setFlash] = useState<Flash | null>(null);
  const [pops, setPops] = useState<Pop[]>([]);
  const [cellPx, setCellPx] = useState(52);
  const simRef = useRef<BbState | null>(null);
  const movesRef = useRef<BbMove[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef(true);
  const popId = useRef(0);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  useEffect(() => {
    try { const s = localStorage.getItem(SOUND_KEY); if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; } } catch { /* 무시 */ }
  }, []);

  // 판 칸 크기 (끌 때 블록 크기를 판과 맞춘다)
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => setCellPx(el.getBoundingClientRect().width / BB_SIZE);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const loadRanking = useCallback(async () => {
    const res = await fetch(`${API}?period=week`).catch(() => null);
    if (!res?.ok) return;
    const j = await res.json();
    setRanking(j.ranking ?? []);
    setMe(j.me ?? null);
  }, []);
  useEffect(() => { loadRanking(); }, [loadRanking]);

  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try { ctxA().resume(); } catch { /* 무시 */ }
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "시작하지 못했어요.");
      const sim = createBb(j.seed);
      simRef.current = sim;
      movesRef.current = [];
      setSnap(snapOf(sim));
      setResult(null);
      setSelected(null);
      setCursor(null);
      setFlash(null);
      setPops([]);
      setPhase("playing");
    } catch (err) {
      setResult({ error: (err as Error).message });
      setPhase("over");
    } finally {
      setBusy(false);
    }
  }, [busy]);

  /** 마지막으로 보낸 기록 (저장에 실패하면 같은 내용 그대로 다시 보낸다) */
  const sentRef = useRef<string | null>(null);
  const send = useCallback(async () => {
    const body = sentRef.current;
    if (!body) return;
    setResult(null);
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      const j = await res.json();
      setResult(res.ok ? j : { error: j.error || "기록 저장에 실패했어요.", retry: !!j.retry || res.status >= 500 });
      loadRanking();
    } catch {
      // 인터넷이 끊겼거나 서버 응답을 못 받음 → 같은 기록으로 다시 보낼 수 있다 (이미 저장됐으면 서버가 그 결과를 돌려준다)
      setResult({ error: "기록 저장에 실패했어요. 인터넷 연결을 확인하고 다시 보내 주세요.", retry: true });
    }
  }, [loadRanking]);
  const submit = useCallback(async () => {
    sentRef.current = JSON.stringify({ action: "submit", moves: movesRef.current });
    await send();
  }, [send]);

  const addPop = (text: string, big = false) => {
    const id = ++popId.current;
    setPops(p => [...p.slice(-3), { id, text, big }]);
    setTimeout(() => setPops(p => p.filter(x => x.id !== id)), 1100);
  };

  /** 블록 놓기 (끌어 놓기 · 눌러 놓기 · 키보드 공통) */
  const place = useCallback((slot: number, x: number, y: number) => {
    const sim = simRef.current;
    if (!sim || sim.over) return false;
    const before = sim.board.slice();
    const pieceId = sim.tray[slot];
    const r = placeBb(sim, slot, x, y);
    if (!r || pieceId === null || pieceId === undefined) return false;
    movesRef.current.push([slot, x, y]);
    const n = r.rows.length + r.cols.length;
    if (n > 0) {
      // 지워진 칸 반짝임: 놓기 전에 있던 색, 방금 놓은 칸은 그 블록 색
      const pieceColor = BB_PIECES[pieceId].color;
      const seen = new Set<number>();
      const cells: Flash["cells"] = [];
      const mark = (i: number) => { if (!seen.has(i)) { seen.add(i); cells.push({ i, color: before[i] || pieceColor }); } };
      for (const row of r.rows) for (let k = 0; k < BB_SIZE; k++) mark(row * BB_SIZE + k);
      for (const col of r.cols) for (let k = 0; k < BB_SIZE; k++) mark(k * BB_SIZE + col);
      setFlash({ cells, at: Date.now() });
      setTimeout(() => setFlash(f => (f && Date.now() - f.at >= FLASH_MS ? null : f)), FLASH_MS + 30);
      if (soundRef.current) sfx.clear(n, r.combo);
      addPop(`+${r.lineScore}${r.combo > 1 ? ` · 콤보 ×${r.combo}` : ""}`, n >= 3 || r.combo >= 3);
      if (r.perfect) { addPop(`PERFECT +${PERFECT_BONUS}`, true); if (soundRef.current) sfx.perfect(); }
    } else if (soundRef.current) sfx.place();
    setSnap(snapOf(sim));
    setSelected(null);
    setCursor(null);
    if (sim.over) {
      if (soundRef.current) setTimeout(sfx.over, 250);
      setTimeout(() => { setPhase("over"); submit(); }, 600);
    }
    return true;
  }, [submit]);

  // 끌어 놓은 블록의 왼쪽 위가 판의 어느 칸에 오는지
  const dropTarget = useCallback((d: Drag) => {
    const el = boardRef.current;
    const tray = snap?.tray;
    if (!el || !tray) return null;
    const id = tray[d.slot];
    if (id === null || id === undefined) return null;
    const p = BB_PIECES[id];
    const rect = el.getBoundingClientRect();
    const cell = rect.width / BB_SIZE;
    const left = d.x - (p.w * cell) / 2;
    const top = d.touch ? d.y - p.h * cell - cell * TOUCH_LIFT + cell / 2 : d.y - (p.h * cell) / 2;
    return { id, x: Math.round((left - rect.left) / cell), y: Math.round((top - rect.top) / cell), left, top, cell };
  }, [snap]);

  // ---------- 끌기 ----------
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const moved = d.moved || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6;
      setDrag({ ...d, x: e.clientX, y: e.clientY, moved });
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      setDrag(null);
      if (!d.moved) { // 그냥 누른 거면 고르기
        setSelected(s => (s === d.slot ? null : d.slot));
        if (soundRef.current) sfx.pick();
        return;
      }
      const t = dropTarget({ ...d, x: e.clientX, y: e.clientY });
      if (t && snap && canPlace(snap.board, t.id, t.x, t.y)) place(d.slot, t.x, t.y);
    };
    const cancel = (e: PointerEvent) => { if (dragRef.current?.pointerId === e.pointerId) setDrag(null); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [drag, dropTarget, place, snap]);

  const startDrag = (slot: number, e: React.PointerEvent) => {
    if (phase !== "playing" || !snap || snap.tray[slot] === null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { ctxA().resume(); } catch { /* 무시 */ }
    setDrag({ slot, pointerId: e.pointerId, touch: e.pointerType !== "mouse", x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false });
  };

  // ---------- 고른 블록: 판 위 마우스/터치로 자리 고르기 ----------
  const cellFromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const el = boardRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cell = r.width / BB_SIZE;
    return { cx: Math.floor((e.clientX - r.left) / cell), cy: Math.floor((e.clientY - r.top) / cell) };
  };
  const anchorFor = (id: number, cx: number, cy: number) => {
    const p = BB_PIECES[id];
    return {
      x: Math.max(0, Math.min(BB_SIZE - p.w, cx - Math.floor((p.w - 1) / 2))),
      y: Math.max(0, Math.min(BB_SIZE - p.h, cy - Math.floor((p.h - 1) / 2))),
    };
  };
  const selId = selected !== null && snap ? snap.tray[selected] : null;
  const onBoardMove = (e: React.PointerEvent) => {
    if (selId === null || selId === undefined || drag || e.pointerType !== "mouse") return;
    const c = cellFromEvent(e);
    if (c) setCursor(anchorFor(selId, c.cx, c.cy));
  };
  const onBoardClick = (e: React.MouseEvent) => {
    if (selected === null || selId === null || selId === undefined || drag) return;
    const c = cellFromEvent(e);
    if (!c) return;
    const a = anchorFor(selId, c.cx, c.cy);
    if (!place(selected, a.x, a.y)) setCursor(a);
  };

  // ---------- 키보드 ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (phase !== "playing") {
        if ((e.code === "Space" || e.code === "Enter") && !busy) { e.preventDefault(); start(); }
        return;
      }
      const s = simRef.current;
      if (!s) return;
      const num = ["Digit1", "Digit2", "Digit3", "Numpad1", "Numpad2", "Numpad3"].indexOf(e.code);
      if (num >= 0) {
        const slot = num % 3;
        if (s.tray[slot] === null) return;
        e.preventDefault();
        setSelected(slot);
        const p = BB_PIECES[s.tray[slot]!];
        setCursor(c => {
          const base = c ?? { x: Math.floor((BB_SIZE - p.w) / 2), y: Math.floor((BB_SIZE - p.h) / 2) };
          return { x: Math.min(base.x, BB_SIZE - p.w), y: Math.min(base.y, BB_SIZE - p.h) };
        });
        if (soundRef.current) sfx.pick();
        return;
      }
      if (selected === null || s.tray[selected] === null) return;
      const p = BB_PIECES[s.tray[selected]!];
      const mv: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] };
      if (mv[e.code]) {
        e.preventDefault();
        const [dx, dy] = mv[e.code];
        setCursor(c => {
          const b = c ?? { x: 0, y: 0 };
          return { x: Math.max(0, Math.min(BB_SIZE - p.w, b.x + dx)), y: Math.max(0, Math.min(BB_SIZE - p.h, b.y + dy)) };
        });
      } else if ((e.code === "Space" || e.code === "Enter") && cursor) {
        e.preventDefault();
        place(selected, cursor.x, cursor.y);
      } else if (e.code === "Escape") {
        setSelected(null); setCursor(null);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [phase, busy, start, selected, cursor, place]);

  // 판이 바뀌어 고른 블록이 없어지면 고르기 취소
  useEffect(() => {
    if (selected !== null && snap && snap.tray[selected] === null) { setSelected(null); setCursor(null); }
  }, [snap, selected]);

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });

  // ---------- 미리보기 ----------
  let preview: { id: number; x: number; y: number; ok: boolean } | null = null;
  if (snap && phase === "playing") {
    if (drag?.moved) {
      const t = dropTarget(drag);
      if (t && t.x >= -1 && t.y >= -1 && t.x <= BB_SIZE && t.y <= BB_SIZE) preview = { id: t.id, x: t.x, y: t.y, ok: canPlace(snap.board, t.id, t.x, t.y) };
    } else if (selId !== null && selId !== undefined && cursor) {
      preview = { id: selId, x: cursor.x, y: cursor.y, ok: canPlace(snap.board, selId, cursor.x, cursor.y) };
    }
  }
  const previewCells = new Set<number>();
  const clearCells = new Set<number>();
  if (preview && snap) {
    const p = BB_PIECES[preview.id];
    for (const [cx, cy] of p.cells) {
      const x = preview.x + cx, y = preview.y + cy;
      if (x >= 0 && y >= 0 && x < BB_SIZE && y < BB_SIZE) previewCells.add(y * BB_SIZE + x);
    }
    if (preview.ok) {
      const l = linesIfPlaced(snap.board, preview.id, preview.x, preview.y);
      for (const r of l.rows) for (let k = 0; k < BB_SIZE; k++) clearCells.add(r * BB_SIZE + k);
      for (const c of l.cols) for (let k = 0; k < BB_SIZE; k++) clearCells.add(k * BB_SIZE + c);
    }
  }
  const previewColor = preview ? BB_COLORS[BB_PIECES[preview.id].color] : "";
  const flashing = flash && Date.now() - flash.at < FLASH_MS ? flash : null;
  const flashMap = new Map<number, number>(flashing ? flashing.cells.map(c => [c.i, c.color]) : []);
  const ghost = drag?.moved ? dropTarget(drag) : null;
  const board = snap?.board ?? Array.from({ length: BB_SIZE * BB_SIZE }, () => 0);
  const comboLeft = snap && snap.combo > 0 ? COMBO_KEEP - snap.sinceClear : 0;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>🧩 블록블라스트</h2>
          <p className={styles.sub}>
            아래 블록 3개를 판에 끌어다 놓아요. <b>가로 · 세로 줄</b>이 꽉 차면 사라지고, 연달아 지우면 <b>콤보</b>!
            판을 다 비우면 <b>+{PERFECT_BONUS}</b>. 놓을 곳이 없으면 끝이에요. 블록을 눌러 고르고 판을 눌러도 되고, 키보드는 1·2·3 → 방향키 → Space.
          </p>
        </div>
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>

      <div className={styles.layout}>
        <div className={styles.stage}>
          <div className={styles.hud}>
            <div className={styles.scoreBox}><span>점수</span><b>{(snap?.score ?? 0).toLocaleString()}</b></div>
            <div className={`${styles.comboBox} ${snap && snap.combo > 1 ? styles.comboOn : ""}`}>
              <span>콤보</span>
              <b>{snap && snap.combo > 0 ? `×${snap.combo}` : "-"}</b>
              {snap && snap.combo > 0 && <small>{comboLeft}번 안에 또 지우면 ×{snap.combo + 1}</small>}
            </div>
            <div className={styles.scoreBox}><span>내 최고</span><b className={styles.best}>{me ? me.score.toLocaleString() : "-"}</b></div>
          </div>

          <div className={styles.boardWrap}>
            <div
              ref={boardRef}
              className={`${styles.board} ${selected !== null ? styles.boardPick : ""}`}
              onPointerMove={onBoardMove}
              onPointerLeave={e => { if (e.pointerType === "mouse" && selected !== null) setCursor(null); }}
              onClick={onBoardClick}
              role="grid"
              aria-label="블록블라스트 판"
            >
              {board.map((v, i) => {
                const pv = previewCells.has(i);
                const willClear = clearCells.has(i);
                return (
                  <div
                    key={i}
                    className={`${styles.cell} ${v ? styles.filled : ""} ${pv && v === 0 ? (preview?.ok ? styles.ghostOk : styles.ghostBad) : ""} ${willClear ? styles.willClear : ""}`}
                    style={{ ["--c" as string]: v ? BB_COLORS[v] : pv ? previewColor : undefined }}
                  >
                    {flashMap.has(i) && <i key={flashing!.at} className={styles.flash} style={{ ["--c" as string]: BB_COLORS[flashMap.get(i)!] }} />}
                  </div>
                );
              })}
              <div className={styles.pops} aria-live="polite">
                {pops.map(p => <span key={p.id} className={`${styles.pop} ${p.big ? styles.popBig : ""}`}>{p.text}</span>)}
              </div>
            </div>

            {phase === "idle" && (
              <div className={styles.overlay}>
                <b className={styles.big}>블록블라스트</b>
                <span>줄을 채워서 지우고, 콤보로 점수를 쌓아 보세요!</span>
                <button className="btn-primary" onClick={start} disabled={busy}>▶ 시작 <small>(Space)</small></button>
              </div>
            )}
            {phase === "over" && (
              <div className={styles.overlay}>
                <span className={styles.label}>더 놓을 곳이 없어요</span>
                <b className={styles.big}>{(snap?.score ?? 0).toLocaleString()}점</b>
                {snap && <span className={styles.muted}>지운 줄 {snap.lines}개</span>}
                {!result && <span className={styles.muted}>기록 확인 중…</span>}
                {result && "error" in result && <span className={styles.err}>{result.error}</span>}
              {result && "error" in result && result.retry && (
                <button className="btn-secondary" onClick={send}>⇪ 기록 다시 보내기</button>
              )}
                {result && !("error" in result) && (
                  <span className={styles.muted}>
                    {result.isNewBest ? <em className={styles.newBest}>🎉 내 최고 기록!</em> : <>내 최고 {result.best.toLocaleString()}점</>}
                    {result.weekRank ? <> · 이번 주 {result.weekRank}위</> : null}
                  </span>
                )}
                <button className="btn-primary" onClick={start} disabled={busy}>↻ 다시 하기 <small>(Space)</small></button>
              </div>
            )}
          </div>

          <div className={styles.tray}>
            {Array.from({ length: TRAY }, (_, slot) => {
              const id = snap?.tray[slot] ?? null;
              const dragging = drag?.slot === slot && drag.moved;
              const fits = id !== null && snap ? fitsAnywhere(snap.board, id) : false;
              return (
                <button
                  key={slot}
                  type="button"
                  className={`${styles.slot} ${selected === slot ? styles.slotOn : ""}`}
                  onPointerDown={e => startDrag(slot, e)}
                  disabled={phase !== "playing" || id === null}
                  aria-label={id === null ? `${slot + 1}번 칸 (비었음)` : `${slot + 1}번 블록${fits ? "" : " (놓을 곳 없음)"}`}
                >
                  <span className={styles.slotNo}>{slot + 1}</span>
                  {id !== null && !dragging && <PieceView id={id} cell={Math.min(26, cellPx * 0.5)} dim={!fits} />}
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.side}>
          <div className={`ui-card ${styles.help}`}>
            <b>점수</b>
            <ul>
              <li>블록을 놓으면 칸 수만큼 +1점씩</li>
              <li>한 번에 지운 줄: 1줄 {linePoints(1)} · 2줄 {linePoints(2)} · 3줄 {linePoints(3)} · 4줄 {linePoints(4)}점</li>
              <li>줄을 지운 뒤 {COMBO_KEEP}번 안에 또 지우면 <b>콤보</b> (줄 점수 ×2, ×3 …)</li>
              <li>판을 완전히 비우면 <b>퍼펙트 +{PERFECT_BONUS}</b></li>
            </ul>
          </div>
          <aside className={`ui-card ${styles.rank}`}>
            <div className={styles.rankHead}>
              <b>🏆 랭킹</b>
              <span className={rp.weekTag}>이번 주</span>
            </div>
            {ranking.length === 0 && <p className={styles.empty}>아직 기록이 없어요. 첫 기록을 남겨 보세요!</p>}
            <ol className={styles.list}>
              {shownRank.map((r, i) => (
                <li key={r.userId} className={me?.userId === r.userId ? styles.mine : ""}>
                  <span className={`${styles.no} ${i < 3 ? styles[`top${i + 1}`] : ""}`}>{i + 1}</span>
                  <span className={styles.who}><ProfileName userId={r.userId} nickname={r.nickname} size={22} /></span>
                  <b className={styles.score}>{r.score.toLocaleString()}점</b>
                </li>
              ))}
            </ol>
            {rankMore}
            {me && me.rank > shownRank.length && <div className={styles.myRow}>내 순위 {me.rank}위 · {me.score.toLocaleString()}점</div>}
            <WeeklyRewardFooter game="blockblast" />
          </aside>
        </div>
      </div>

      {/* 끌고 있는 블록 (판 칸 크기 그대로, 터치는 손가락 위로 띄움) */}
      {ghost && (
        <div className={styles.dragGhost} style={{ left: ghost.left, top: ghost.top }}>
          <PieceView id={ghost.id} cell={ghost.cell} />
        </div>
      )}
    </div>
  );
}
