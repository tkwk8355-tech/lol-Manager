"use client";

// =============================================================
// 미니게임: 길건너기 (가장 멀리 간 칸 수 랭킹)
// - 한 칸씩 뛰어 잔디 · 도로 · 강 · 철길을 건너 최대한 멀리 간다. 차 · 기차에 치이거나 강에 빠지면 끝.
//   꾸물거리면 화면이 밀려와 독수리가 잡아간다.
// - 방향키/WASD (Space = 앞으로), 폰은 화면을 톡 누르면 앞으로, 밀면 그 방향으로.
// - 판은 1초 30틱 고정으로 돌고, 받아들여진 뛰기 [틱, 방향] 기록을 서버에 보내면 서버가 같은 시드로 다시 돌려 확인한다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ProfileName from "../ProfileName";
import styles from "./CrossyGame.module.css";
import { WeeklyRewardFooter, useRankPreview } from "./RankPreview";
import rp from "./RankPreview.module.css";
import {
  COLS, COUNTDOWN_MS, DEATH_TEXT, HOP_TICKS, SUB, TICK_HZ, canHop, createSim, laneObjects, railState, rowAt, stepSim,
  type Dir, type Moves, type Row, type SimState,
} from "@/lib/crossyShared";

const API = "/api/minigame/crossy";
const CELL = 60;
const MARGIN = 1; // 판 양옆으로 보이는 칸
const VIEW_W = (COLS + MARGIN * 2) * CELL;
const VIEW_ROWS = 17;
const VIEW_H = VIEW_ROWS * CELL;
const BELOW = 2.5; // 화면 기준선(cam) 아래로 보이는 줄
const SOUND_KEY = "crossy-sound";
const TICK_MS = 1000 / TICK_HZ;

type Phase = "idle" | "countdown" | "playing" | "dead";
type RankRow = { userId: number; nickname: string; score: number };
type Result = { distance: number; best: number; isNewBest: boolean; weekRank: number | null } | { error: string };

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const ctxA = () => (audioCtx ??= new AudioContext());
const tone = (f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "square") => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* 무시 */ }
};
const sfx = {
  hop: () => tone(520, 820, 0.07, 0.05),
  beep: (f: number) => tone(f, f, 0.16, 0.08, "triangle"),
  crash: () => { tone(180, 40, 0.35, 0.18, "sawtooth"); tone(90, 30, 0.5, 0.14); },
  splash: () => { tone(900, 120, 0.4, 0.08, "sine"); tone(400, 80, 0.5, 0.06, "triangle"); },
  eagle: () => { tone(1200, 1800, 0.18, 0.06, "sawtooth"); setTimeout(() => tone(1500, 900, 0.3, 0.05, "sawtooth"), 160); },
};

// ------------------------------ 그리기 ------------------------------

const sx = (px: number) => (px / SUB + MARGIN) * CELL; // 가로 위치 → 화면 x
/** 줄 위쪽 끝 화면 y */
const rowTop = (row: number, cam: number) => VIEW_H - (row - cam + BELOW + 1) * CELL;

const CAR_COLORS = ["#ff5d5d", "#4fa3ff", "#ffc93c", "#9b6bff", "#4fd18b"];
const TRUCK_COLORS = ["#f08a3c", "#3cc0c8", "#e2e2e2"];

const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

/** 위에서 비스듬히 본 상자: 윗면 + 앞면(아래쪽 두께) */
const box = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, depth: number, color: string) => {
  g.fillStyle = "rgba(0,0,0,0.22)";
  g.fillRect(x + 4, y + 6, w, h + depth);
  g.fillStyle = shade(color, 0.72);
  g.fillRect(x, y + h, w, depth);
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
};

const drawGround = (g: CanvasRenderingContext2D, row: Row, index: number, y: number, prev: Row | undefined, next: Row | undefined, t: number) => {
  if (row.type === "grass") {
    g.fillStyle = index % 2 === 0 ? "#8fd664" : "#86cd5b";
    g.fillRect(0, y, VIEW_W, CELL);
    g.fillStyle = "rgba(255,255,255,0.08)";
    for (let c = 0; c < COLS + 2; c++) if ((c * 7 + index * 3) % 5 === 0) g.fillRect(c * CELL + 18, y + 22, 4, 8);
  } else if (row.type === "road") {
    g.fillStyle = "#4a4e57";
    g.fillRect(0, y, VIEW_W, CELL);
    if (next?.type === "road") { // 차선 점선
      g.fillStyle = "rgba(255,255,255,0.55)";
      for (let x = 10; x < VIEW_W; x += 46) g.fillRect(x, y - 2, 24, 4);
    }
    if (prev?.type !== "road") { g.fillStyle = "#3b3e46"; g.fillRect(0, y + CELL - 5, VIEW_W, 5); }
  } else if (row.type === "river") {
    g.fillStyle = "#4aa7e6";
    g.fillRect(0, y, VIEW_W, CELL);
    g.strokeStyle = "rgba(255,255,255,0.28)";
    g.lineWidth = 2;
    const dir = Math.sign(row.lane.v) || 1;
    for (let i = 0; i < 6; i++) {
      const x = ((i * 140 + index * 53 + t * dir * 0.6) % (VIEW_W + 80) + VIEW_W + 80) % (VIEW_W + 80) - 40;
      const yy = y + 14 + ((i * 17 + index * 11) % 32);
      g.beginPath(); g.moveTo(x, yy); g.quadraticCurveTo(x + 10, yy - 4, x + 20, yy); g.stroke();
    }
  } else {
    g.fillStyle = "#9b8f80";
    g.fillRect(0, y, VIEW_W, CELL);
    g.fillStyle = "#6e4f35";
    for (let x = 4; x < VIEW_W; x += 22) g.fillRect(x, y + 12, 10, CELL - 24);
    g.fillStyle = "#c9ced6";
    g.fillRect(0, y + 18, VIEW_W, 4);
    g.fillRect(0, y + CELL - 22, VIEW_W, 4);
  }
};

const drawTree = (g: CanvasRenderingContext2D, x: number, y: number, k: number) => {
  box(g, x + 22, y + 34, 16, 10, 8, "#8a5a33");
  const h = 26 + (k % 3) * 6;
  box(g, x + 8, y + 34 - h, 44, h, 10, k % 2 ? "#3fae4a" : "#36a043");
  g.fillStyle = "rgba(255,255,255,0.12)";
  g.fillRect(x + 12, y + 38 - h, 14, 8);
};

const drawCar = (g: CanvasRenderingContext2D, l: number, r: number, y: number, color: string, dir: number, truck: boolean) => {
  const x = sx(l), w = sx(r) - sx(l);
  box(g, x, y + 10, w, 30, 12, color);
  if (truck) {
    const cabW = 26;
    const cx = dir > 0 ? x + w - cabW : x;
    box(g, cx, y + 4, cabW, 34, 10, shade(color, 1.15));
    g.fillStyle = "#bfe6ff";
    g.fillRect(dir > 0 ? cx + cabW - 9 : cx + 3, y + 10, 6, 22);
  } else {
    g.fillStyle = shade(color, 0.85);
    g.fillRect(x + w * 0.22, y + 4, w * 0.56, 26);
    g.fillStyle = "#bfe6ff";
    g.fillRect(dir > 0 ? x + w * 0.62 : x + w * 0.24, y + 8, w * 0.14, 18);
  }
  // 바퀴
  g.fillStyle = "#222";
  for (const wx of [x + 8, x + w - 18]) g.fillRect(wx, y + 46, 10, 6);
  // 전조등
  g.fillStyle = "#fff6b0";
  g.fillRect(dir > 0 ? x + w - 4 : x, y + 14, 4, 6);
  g.fillRect(dir > 0 ? x + w - 4 : x, y + 30, 4, 6);
};

const drawLog = (g: CanvasRenderingContext2D, l: number, r: number, y: number) => {
  const x = sx(l), w = sx(r) - sx(l);
  g.fillStyle = "rgba(0,0,0,0.18)";
  g.fillRect(x + 3, y + 16, w, 34);
  g.fillStyle = "#7b4f2c";
  g.fillRect(x, y + 12, w, 32);
  g.fillStyle = "#946239";
  g.fillRect(x, y + 12, w, 10);
  g.fillStyle = "#c79a66";
  g.beginPath(); g.ellipse(x + 4, y + 28, 5, 15, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(x + w - 4, y + 28, 5, 15, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(60,35,15,0.45)"; g.lineWidth = 2;
  for (let k = x + 26; k < x + w - 20; k += 34) { g.beginPath(); g.moveTo(k, y + 24); g.lineTo(k + 14, y + 24); g.stroke(); }
};

const drawTrain = (g: CanvasRenderingContext2D, l: number, r: number, y: number, dir: number) => {
  const x = sx(l), w = sx(r) - sx(l);
  box(g, x, y + 4, w, 38, 12, "#d8433d");
  g.fillStyle = "#f2f2f2";
  g.fillRect(x, y + 26, w, 6);
  g.fillStyle = "#bfe6ff";
  for (let k = x + 20; k < x + w - 30; k += 44) g.fillRect(k, y + 10, 26, 12);
  g.fillStyle = "#fff6b0";
  g.fillRect(dir > 0 ? x + w - 6 : x, y + 12, 6, 10);
};

const drawSignal = (g: CanvasRenderingContext2D, y: number, on: boolean, t: number) => {
  const x = sx(-0.15 * SUB) - 20;
  g.fillStyle = "#555";
  g.fillRect(x + 8, y + 6, 5, 40);
  const blink = on && Math.floor(t / 8) % 2 === 0;
  g.fillStyle = blink ? "#ff3b30" : "#5a1e1c";
  g.beginPath(); g.arc(x + 10, y + 10, 7, 0, Math.PI * 2); g.fill();
  if (blink) { g.fillStyle = "rgba(255,59,48,0.25)"; g.beginPath(); g.arc(x + 10, y + 10, 16, 0, Math.PI * 2); g.fill(); }
};

/** 주인공: 동그란 떡 모양 (윗면 + 앞면) + 새싹 */
const drawHero = (g: CanvasRenderingContext2D, cx: number, cy: number, lift: number, squash: number, face: Dir) => {
  const w = 34, h = 26 * squash, d = 12 * squash;
  const x = cx - w / 2, y = cy - h / 2 - lift - 6;
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.beginPath(); g.ellipse(cx + 3, cy + 12, 18, 7, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#e6dcc6";
  g.beginPath(); g.roundRect(x, y + h - 4, w, d + 4, 7); g.fill();
  g.fillStyle = "#fff8ea";
  g.beginPath(); g.roundRect(x, y, w, h, 9); g.fill();
  if (squash > 0.6) {
    const ex = face === 2 ? 4 : face === 4 ? -4 : 0;
    const ey = face === 3 ? 3 : face === 1 ? -3 : 0;
    g.fillStyle = "#2b2b2b";
    g.fillRect(cx - 8 + ex, cy - 8 - lift + ey, 4, 5);
    g.fillRect(cx + 4 + ex, cy - 8 - lift + ey, 4, 5);
    g.fillStyle = "rgba(255,120,140,0.55)";
    g.fillRect(cx - 13 + ex, cy - 2 - lift + ey, 5, 3);
    g.fillRect(cx + 8 + ex, cy - 2 - lift + ey, 5, 3);
    // 새싹
    g.fillStyle = "#4fbf4a";
    g.beginPath(); g.ellipse(cx - 4, y - 4, 6, 3, -0.6, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(cx + 4, y - 5, 6, 3, 0.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#3a8f36"; g.fillRect(cx - 1, y - 4, 2, 5);
  }
};

const drawEagle = (g: CanvasRenderingContext2D, x: number, y: number, flap: number) => {
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.beginPath(); g.ellipse(x + 10, y + 60, 40, 12, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#5b3a24";
  g.beginPath();
  g.moveTo(x - 60, y - 10 + flap); g.lineTo(x, y + 6); g.lineTo(x + 60, y - 10 + flap); g.lineTo(x, y - 6); g.closePath(); g.fill();
  g.fillStyle = "#f2f2f2"; g.beginPath(); g.arc(x, y + 8, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#ffb703"; g.beginPath(); g.moveTo(x - 3, y + 14); g.lineTo(x + 3, y + 14); g.lineTo(x, y + 22); g.fill();
};

// ------------------------------ 메인 ------------------------------

const KEY_DIR: Record<string, Dir> = {
  ArrowUp: 1, KeyW: 1, Space: 1, ArrowRight: 2, KeyD: 2, ArrowDown: 3, KeyS: 3, ArrowLeft: 4, KeyA: 4,
};

type Hop = { fromRow: number; fromPx: number; tick: number; dir: Dir };

export default function CrossyGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [countdown, setCountdown] = useState(3);
  const [result, setResult] = useState<Result | null>(null);
  const [ranking, setRanking] = useState<RankRow[]>([]);
  const [me, setMe] = useState<(RankRow & { rank: number }) | null>(null);
  const { shown: shownRank, more: rankMore } = useRankPreview(ranking, "week");
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastDist, setLastDist] = useState(0);
  const [deathText, setDeathText] = useState("");
  const phaseRef = useRef<Phase>("idle");
  const simRef = useRef<SimState | null>(null);
  const movesRef = useRef<Moves>([]);
  const queueRef = useRef<Dir[]>([]);
  const hopRef = useRef<Hop | null>(null);
  const soundRef = useRef(true);
  const deathAtRef = useRef(0);
  const camRef = useRef(0);

  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };

  useEffect(() => {
    try { const s = localStorage.getItem(SOUND_KEY); if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; } } catch { /* 무시 */ }
  }, []);

  const loadRanking = useCallback(async () => {
    const res = await fetch(`${API}?period=week`).catch(() => null);
    if (!res?.ok) return;
    const j = await res.json();
    setRanking(j.ranking ?? []);
    setMe(j.me ?? null);
  }, []);
  useEffect(() => { loadRanking(); }, [loadRanking]);

  // 대기 화면에도 판을 보여 준다
  useEffect(() => { simRef.current = createSim(12345); camRef.current = 0; }, []);

  const start = useCallback(async () => {
    if (busy || phaseRef.current === "countdown" || phaseRef.current === "playing") return;
    setBusy(true);
    try { ctxA().resume(); } catch { /* 무시 */ }
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "시작하지 못했어요.");
      simRef.current = createSim(j.seed);
      camRef.current = 0;
      movesRef.current = [];
      queueRef.current = [];
      hopRef.current = null;
      setResult(null);
      setDeathText("");
      setPhaseBoth("countdown");
      const t0 = performance.now();
      const tickCd = () => {
        const left = COUNTDOWN_MS - (performance.now() - t0);
        if (phaseRef.current !== "countdown") return;
        if (left <= 0) { setPhaseBoth("playing"); if (soundRef.current) sfx.beep(880); return; }
        const n = Math.ceil(left / 700);
        setCountdown(c => { if (c !== n && soundRef.current) sfx.beep(520); return n; });
        requestAnimationFrame(tickCd);
      };
      setCountdown(3);
      if (soundRef.current) sfx.beep(520);
      requestAnimationFrame(tickCd);
    } catch (err) {
      setResult({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const submit = useCallback(async (endTick: number) => {
    try {
      const res = await fetch(API, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit", moves: movesRef.current, endTick }),
      });
      const j = await res.json();
      setResult(res.ok ? j : { error: j.error || "기록 저장에 실패했어요." });
      loadRanking();
    } catch {
      setResult({ error: "기록 저장에 실패했어요." });
    }
  }, [loadRanking]);

  const push = useCallback((dir: Dir) => {
    if (phaseRef.current !== "playing") return;
    if (queueRef.current.length < 2) queueRef.current.push(dir);
  }, []);

  // ---------- 키보드 ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const dir = KEY_DIR[e.code];
      if (dir && phaseRef.current !== "idle") e.preventDefault();
      if ((e.code === "Space" || e.code === "Enter") && (phaseRef.current === "idle" || (phaseRef.current === "dead" && performance.now() - deathAtRef.current > 800))) {
        e.preventDefault();
        start();
        return;
      }
      if (dir && !e.repeat) push(dir);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [start, push]);

  // ---------- 터치: 톡 = 앞, 밀기 = 그 방향 ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let origin: { x: number; y: number; id: number } | null = null;
    const ts = (e: TouchEvent) => {
      if (phaseRef.current !== "playing" && phaseRef.current !== "countdown") return;
      e.preventDefault();
      const t = e.changedTouches[0];
      origin = { x: t.clientX, y: t.clientY, id: t.identifier };
    };
    const te = (e: TouchEvent) => {
      if (!origin) return;
      const t = [...e.changedTouches].find(x => x.identifier === origin!.id);
      if (!t) return;
      e.preventDefault();
      const dx = t.clientX - origin.x, dy = t.clientY - origin.y;
      origin = null;
      if (Math.hypot(dx, dy) < 22) { push(1); return; }
      if (Math.abs(dx) > Math.abs(dy)) push(dx > 0 ? 2 : 4); else push(dy > 0 ? 3 : 1);
    };
    c.addEventListener("touchstart", ts, { passive: false });
    c.addEventListener("touchend", te, { passive: false });
    c.addEventListener("touchcancel", () => { origin = null; });
    return () => { c.removeEventListener("touchstart", ts); c.removeEventListener("touchend", te); };
  }, [push]);

  // ---------- 판 돌리기 + 그리기 ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    let raf = 0;
    let acc = 0;
    let last = performance.now();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - last);
      last = now;
      const sim = simRef.current;
      if (!sim) return;

      if (phaseRef.current === "playing" && !sim.dead) {
        acc += dt;
        while (acc >= TICK_MS && !sim.dead) {
          acc -= TICK_MS;
          let dir: Dir | 0 = 0;
          if (queueRef.current.length && canHop(sim)) dir = queueRef.current.shift()!;
          const fromRow = sim.row, fromPx = sim.px, tick = sim.tick;
          if (stepSim(sim, dir) && dir) {
            movesRef.current.push([tick, dir]);
            hopRef.current = { fromRow, fromPx, tick, dir };
            if (soundRef.current) sfx.hop();
          }
          if (sim.dead) {
            deathAtRef.current = performance.now();
            setPhaseBoth("dead");
            setLastDist(sim.maxRow);
            setDeathText(sim.reason ? DEATH_TEXT[sim.reason] : "");
            if (soundRef.current) {
              if (sim.reason === "water" || sim.reason === "edge") sfx.splash();
              else if (sim.reason === "eagle") sfx.eagle();
              else sfx.crash();
            }
            submit(sim.tick);
          }
        }
      } else acc = 0;

      const alpha = phaseRef.current === "playing" && !sim.dead ? acc / TICK_MS : 0;
      const T = sim.tick + alpha; // 차 · 통나무는 틱 사이도 부드럽게
      // 카메라: 틱 사이를 부드럽게 따라간다
      const targetCam = sim.cam / SUB;
      camRef.current += (targetCam - camRef.current) * Math.min(1, dt / 120);
      const cam = camRef.current;

      g.clearRect(0, 0, VIEW_W, VIEW_H);
      const top = Math.ceil(cam + VIEW_ROWS - BELOW);
      const bottom = Math.max(0, Math.floor(cam - BELOW - 1));
      rowAt(sim, top + 1);

      // 1) 바닥
      for (let r = top; r >= bottom; r--) drawGround(g, sim.rows[r], r, rowTop(r, cam), sim.rows[r - 1], sim.rows[r + 1], T);
      if (bottom === 0) { // 출발선 뒤는 숲
        const y = rowTop(-1, cam);
        g.fillStyle = "#5fa243"; g.fillRect(0, y, VIEW_W, VIEW_H - y);
        for (let k = 0; k < COLS + 2; k++) drawTree(g, k * CELL, y, k);
      }

      // 2) 물건 (먼 줄부터)
      const hop = hopRef.current;
      const hopK = hop ? Math.min(1, (T - hop.tick) / HOP_TICKS) : 1;
      const heroRow = hop && hopK < 1 ? hop.fromRow + (sim.row - hop.fromRow) * hopK : sim.row;
      const heroPx = hop && hopK < 1 ? hop.fromPx + (sim.px - hop.fromPx) * hopK : sim.px;
      const heroDrawRow = Math.round(heroRow + 0.25);

      for (let r = top; r >= bottom; r--) {
        const row = sim.rows[r];
        const y = rowTop(r, cam);
        if (row.type === "grass") {
          for (let col = 0; col < COLS; col++) if (row.trees[col]) drawTree(g, sx(col * SUB), y, col + r);
          // 판 밖은 늘 나무
          drawTree(g, 0, y, r); drawTree(g, VIEW_W - CELL, y, r + 1);
        } else if (row.type === "road") {
          const dir = Math.sign(row.lane.v);
          for (const [l, rr, k] of laneObjects(row.lane, T)) {
            if (sx(rr) < -10 || sx(l) > VIEW_W + 10) continue;
            drawCar(g, l, rr, y, row.truck ? TRUCK_COLORS[k % TRUCK_COLORS.length] : CAR_COLORS[k % CAR_COLORS.length], dir, row.truck);
          }
        } else if (row.type === "river") {
          for (const [l, rr] of laneObjects(row.lane, T)) if (sx(rr) > -10 && sx(l) < VIEW_W + 10) drawLog(g, l, rr, y);
        } else {
          const st = railState(row.rail, Math.floor(T));
          drawSignal(g, y, st.warn, T);
          const tr = railState(row.rail, T);
          if (tr.train) drawTrain(g, tr.train[0], tr.train[1], y, Math.sign(row.rail.v));
        }
        if (r === heroDrawRow && phaseRef.current !== "idle") {
          const reason = sim.dead ? sim.reason : null;
          const age = sim.dead ? (performance.now() - deathAtRef.current) / 1000 : 0;
          const cx = sx(heroPx);
          const cy = VIEW_H - (heroRow - cam + BELOW + 0.5) * CELL;
          const lift = hopK < 1 ? Math.sin(hopK * Math.PI) * 14 : 0;
          if (reason === "water" || reason === "edge") {
            g.strokeStyle = `rgba(255,255,255,${Math.max(0, 0.9 - age)})`; g.lineWidth = 3;
            g.beginPath(); g.ellipse(cx, cy + 6, 14 + age * 40, 6 + age * 14, 0, 0, Math.PI * 2); g.stroke();
            if (age < 0.25) drawHero(g, cx, cy + age * 60, 0, 1, hop?.dir ?? 1);
          } else if (reason === "eagle") {
            const k = Math.min(1, age / 0.5);
            if (k < 1) drawHero(g, cx, cy, 0, 1, 1);
          } else {
            drawHero(g, cx, cy, lift, reason === "car" || reason === "train" ? 0.3 : 1, hop?.dir ?? 1);
          }
        }
      }
      // 판 밖 칸 살짝 어둡게
      g.fillStyle = "rgba(10,20,10,0.28)";
      g.fillRect(0, 0, MARGIN * CELL, VIEW_H);
      g.fillRect(VIEW_W - MARGIN * CELL, 0, MARGIN * CELL, VIEW_H);

      // 독수리
      if (sim.dead && sim.reason === "eagle") {
        const age = (performance.now() - deathAtRef.current) / 1000;
        const cx = sx(sim.px), cy = VIEW_H - (sim.row - cam + BELOW + 0.5) * CELL;
        const yy = age < 0.5 ? -80 + (cy + 80) * (age / 0.5) : cy - (age - 0.5) * 900;
        if (yy > -120) {
          drawEagle(g, cx, yy, Math.sin(age * 30) * 12);
          if (age >= 0.5) drawHero(g, cx, yy + 26, 0, 1, 1);
        }
      }

      // 점수
      if (phaseRef.current !== "idle") {
        g.font = "900 46px ui-rounded, system-ui, sans-serif";
        g.textAlign = "left";
        g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,0.45)";
        g.strokeText(String(sim.maxRow), 18, 56);
        g.fillStyle = "#fff";
        g.fillText(String(sim.maxRow), 18, 56);
      }
      if (sim.dead) {
        const age = (performance.now() - deathAtRef.current) / 400;
        if (age < 1) { g.fillStyle = `rgba(255,255,255,${0.5 * (1 - age)})`; g.fillRect(0, 0, VIEW_W, VIEW_H); }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [submit]);

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>🚗 길건너기</h2>
          <p className={styles.sub}>
            차 · 기차를 피하고 통나무를 타면서 <b>최대한 멀리</b> 가세요. 꾸물거리면 독수리가 잡아가요.
            방향키·WASD (Space = 앞으로), 폰은 톡 누르면 앞으로 · 밀면 그 방향으로 가요.
          </p>
        </div>
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>

      <div className={styles.layout}>
        <div className={styles.stage}>
          <canvas ref={canvasRef} width={VIEW_W} height={VIEW_H} className={styles.canvas} />
          {phase === "idle" && (
            <div className={styles.overlay}>
              <b className={styles.big}>길건너기</b>
              <span>한 칸이라도 더 멀리!</span>
              <button className="btn-primary" onClick={start} disabled={busy}>▶ 시작 <small>(Space)</small></button>
            </div>
          )}
          {phase === "countdown" && <div className={styles.count} key={countdown}>{countdown}</div>}
          {phase === "dead" && (
            <div className={styles.overlay}>
              <span className={styles.label}>{deathText}</span>
              <b className={styles.big}>{lastDist}칸</b>
              {!result && <span className={styles.muted}>기록 확인 중…</span>}
              {result && "error" in result && <span className={styles.err}>{result.error}</span>}
              {result && !("error" in result) && (
                <span className={styles.muted}>
                  {result.isNewBest ? <em className={styles.newBest}>🎉 내 최고 기록!</em> : <>내 최고 {result.best}칸</>}
                  {result.weekRank ? <> · 이번 주 {result.weekRank}위</> : null}
                </span>
              )}
              <button className="btn-primary" onClick={start} disabled={busy}>↻ 다시 하기 <small>(Space)</small></button>
            </div>
          )}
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
                <b className={styles.score}>{r.score}칸</b>
              </li>
            ))}
          </ol>
          {rankMore}
          {me && me.rank > shownRank.length && <div className={styles.myRow}>내 순위 {me.rank}위 · {me.score}칸</div>}
          <p className={styles.tip}>가장 멀리 간 줄 수가 기록이에요. 갈수록 차와 기차가 빨라지고, 통나무는 짧아져요. 철길 경고등이 깜빡이면 기차가 와요!</p>
          <WeeklyRewardFooter game="crossy" />
        </aside>
      </div>
    </div>
  );
}
