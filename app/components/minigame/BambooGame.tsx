"use client";

// =============================================================
// 미니게임: 죽림고수 (화살 피하기 · 오래 버티기 랭킹)
// - 대나무숲 한가운데서 사방으로 날아오는 화살을 피한다. 화살촉에 닿으면 끝 (몸통·깃은 괜찮다).
// - 방향키/WASD(8방향) · 폰은 화면을 누른 채 끌면 그 방향으로 움직인다.
// - 판은 1초 60틱 고정으로 돌고, 입력 기록을 서버에 보내면 서버가 같은 시드로 다시 돌려 기록을 확인한다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ProfileName from "../ProfileName";
import styles from "./BambooGame.module.css";
import { WeeklyRewardFooter, useRankPreview } from "./RankPreview";
import rp from "./RankPreview.module.css";
import {
  ARENA, ARROW_LEN, COUNTDOWN_MS, DT, TICK_HZ, createSim, fmtSurvive, pushInput, stepSim, ticksToMs,
  type Input, type InputRuns, type SimState,
} from "@/lib/bambooShared";

const API = "/api/minigame/bamboo";
const PAD = 44; // 판 바깥 대나무 테두리
const VIEW = ARENA + PAD * 2;
const SOUND_KEY = "bamboo-sound";

type Phase = "idle" | "countdown" | "playing" | "dead";
type RankRow = { userId: number; nickname: string; timeMs: number };
type Result = { timeMs: number; best: number; isNewBest: boolean; weekRank: number | null } | { error: string };

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const ctxA = () => (audioCtx ??= new AudioContext());
let noise: AudioBuffer | null = null;
const getNoise = (ctx: AudioContext) => {
  if (noise) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
};

/** 화살 날아가는 '휙' */
const playWhoosh = (vol: number) => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = getNoise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.Q.value = 2.5;
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09 * vol, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t, Math.random() * 0.5); src.stop(t + 0.25);
  } catch { /* 무시 */ }
};

/** 맞았을 때 '퍽' + 낮은 징 소리 */
const playHit = () => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = getNoise(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    src.connect(lp).connect(g).connect(ctx.destination);
    src.start(t); src.stop(t + 0.16);
    for (const [f, v] of [[110, 0.22], [165, 0.1], [262, 0.05]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine"; o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t + 0.05);
      og.gain.exponentialRampToValueAtTime(v, t + 0.07);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(og).connect(ctx.destination);
      o.start(t + 0.05); o.stop(t + 1.7);
    }
  } catch { /* 무시 */ }
};

const playBeep = (f: number) => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "triangle"; o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + 0.2);
  } catch { /* 무시 */ }
};

// ------------------------------ 그리기 ------------------------------

const rand = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** 배경(땅 + 대나무 테두리)은 한 번만 그려 둔다 */
const makeBackground = () => {
  const c = document.createElement("canvas");
  c.width = c.height = VIEW;
  const g = c.getContext("2d")!;
  const r = rand(7);

  // 숲 바닥
  const ground = g.createRadialGradient(VIEW / 2, VIEW / 2, 60, VIEW / 2, VIEW / 2, VIEW * 0.75);
  ground.addColorStop(0, "#5e6b3d");
  ground.addColorStop(0.6, "#43502c");
  ground.addColorStop(1, "#253019");
  g.fillStyle = ground;
  g.fillRect(0, 0, VIEW, VIEW);
  // 흙 · 이끼 얼룩
  for (let i = 0; i < 260; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(120,100,60,${0.05 + r() * 0.08})` : `rgba(90,130,60,${0.05 + r() * 0.08})`;
    g.beginPath();
    g.ellipse(r() * VIEW, r() * VIEW, 6 + r() * 30, 4 + r() * 18, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // 떨어진 댓잎
  for (let i = 0; i < 420; i++) {
    const x = r() * VIEW, y = r() * VIEW, a = r() * Math.PI, l = 5 + r() * 7;
    g.strokeStyle = `rgba(${150 + r() * 60},${150 + r() * 50},${70 + r() * 30},${0.25 + r() * 0.35})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  // 판 경계 (살짝 밝은 공터)
  g.strokeStyle = "rgba(255,240,200,0.08)";
  g.lineWidth = 2;
  g.strokeRect(PAD, PAD, ARENA, ARENA);

  // 대나무: 세로로 곧게 선 줄기(마디 있음) + 위아래 빽빽한 댓잎
  const stalk = (x: number, w: number, y0: number, y1: number, shade: number) => {
    const grad = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    const base = [110 + shade * 40, 150 + shade * 40, 60 + shade * 20];
    grad.addColorStop(0, `rgb(${base[0] * 0.55},${base[1] * 0.6},${base[2] * 0.5})`);
    grad.addColorStop(0.35, `rgb(${base[0] + 40},${base[1] + 45},${base[2] + 25})`);
    grad.addColorStop(1, `rgb(${base[0] * 0.5},${base[1] * 0.55},${base[2] * 0.45})`);
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fillRect(x - w / 2 + 3, y0, w, y1 - y0); // 그림자
    g.fillStyle = grad;
    g.fillRect(x - w / 2, y0, w, y1 - y0);
    // 마디
    const seg = 46 + r() * 30;
    for (let y = y0 + r() * seg; y < y1; y += seg) {
      g.fillStyle = "rgba(40,60,15,0.75)";
      g.fillRect(x - w / 2 - 1, y, w + 2, 2.5);
      g.fillStyle = "rgba(230,240,170,0.35)";
      g.fillRect(x - w / 2, y + 2.5, w, 1.5);
    }
  };
  const leafCluster = (x: number, y: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, l = 11 + r() * 13;
      g.fillStyle = `rgba(${45 + r() * 50},${100 + r() * 60},${30 + r() * 25},${0.75 + r() * 0.25})`;
      g.beginPath();
      g.ellipse(x + Math.cos(a) * l * 0.6, y + Math.sin(a) * l * 0.6, l, l * 0.2, a, 0, Math.PI * 2);
      g.fill();
    }
  };
  // 왼쪽 · 오른쪽: 굵기와 밝기가 다른 줄기 여러 겹
  for (const side of [0, 1]) {
    for (let i = 0; i < 7; i++) {
      const d = 4 + r() * (PAD - 8);
      const x = side === 0 ? d : VIEW - d;
      stalk(x, 7 + r() * 7, -10, VIEW + 10, r());
    }
  }
  // 위 · 아래: 짧은 줄기 + 잎 덤불
  for (const side of [0, 1]) {
    for (let i = 0; i < 16; i++) {
      const x = PAD + r() * ARENA;
      const len = 10 + r() * (PAD - 10);
      if (side === 0) stalk(x, 6 + r() * 5, -5, len, r()); else stalk(x, 6 + r() * 5, VIEW - len, VIEW + 5, r());
    }
  }
  // 댓잎 덤불 (테두리를 따라)
  for (let i = 0; i < 70; i++) {
    const side = Math.floor(r() * 4), along = r() * VIEW, depth = r() * (PAD + 10);
    const x = side === 0 || side === 2 ? along : side === 1 ? VIEW - depth : depth;
    const y = side === 1 || side === 3 ? along : side === 2 ? VIEW - depth : depth;
    leafCluster(x, y, 4 + Math.floor(r() * 4));
  }
  // 가장자리 어둡게
  const vig = g.createRadialGradient(VIEW / 2, VIEW / 2, ARENA * 0.42, VIEW / 2, VIEW / 2, VIEW * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = vig;
  g.fillRect(0, 0, VIEW, VIEW);
  return c;
};

type Leaf = { x: number; y: number; vx: number; vy: number; a: number; va: number; s: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; c: string };
type Warn = { x: number; y: number; at: number };

const drawPlayer = (g: CanvasRenderingContext2D, x: number, y: number, t: number, moving: boolean, dead: boolean) => {
  const bob = moving && !dead ? Math.sin(t * 0.025) * 1.2 : 0;
  // 그림자
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.ellipse(x + 3, y + 5, 15, 10, 0, 0, Math.PI * 2); g.fill();
  // 어깨 (회색 도복)
  g.fillStyle = dead ? "#6b5a5a" : "#5d6470";
  g.beginPath(); g.ellipse(x, y + 2 + bob, 11, 8, 0, 0, Math.PI * 2); g.fill();
  // 삿갓
  const hat = g.createRadialGradient(x - 4, y - 5 + bob, 1, x, y - 1 + bob, 15);
  hat.addColorStop(0, "#f3dfa2");
  hat.addColorStop(0.7, "#d1b06a");
  hat.addColorStop(1, "#9a7a3c");
  g.fillStyle = hat;
  g.beginPath(); g.arc(x, y - 1 + bob, 16, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(110,80,30,0.55)"; g.lineWidth = 0.9;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.beginPath(); g.moveTo(x, y - 1 + bob); g.lineTo(x + Math.cos(a) * 16, y - 1 + bob + Math.sin(a) * 16); g.stroke();
  }
  g.strokeStyle = "#7a5a24"; g.lineWidth = 1.5;
  g.beginPath(); g.arc(x, y - 1 + bob, 16, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#8c6a2c";
  g.beginPath(); g.arc(x, y - 1 + bob, 2.2, 0, Math.PI * 2); g.fill();
  // 판정 지점 (가운데 작은 점)
  g.fillStyle = dead ? "#ff3b30" : "rgba(255,255,255,0.75)";
  g.beginPath(); g.arc(x, y, dead ? 4 : 2, 0, Math.PI * 2); g.fill();
};

const drawArrow = (g: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, hot: boolean) => {
  const sp = Math.hypot(vx, vy) || 1;
  const ux = vx / sp, uy = vy / sp;
  const tx = x - ux * ARROW_LEN, ty = y - uy * ARROW_LEN;
  const nx = -uy, ny = ux;
  // 그림자
  g.strokeStyle = "rgba(0,0,0,0.28)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(tx + 4, ty + 5); g.lineTo(x + 4, y + 5); g.stroke();
  // 잔상
  g.strokeStyle = "rgba(255,240,200,0.12)"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(tx - ux * 26, ty - uy * 26); g.lineTo(tx, ty); g.stroke();
  // 대
  g.strokeStyle = "#d4b277"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(tx, ty); g.lineTo(x - ux * 7, y - uy * 7); g.stroke();
  // 깃
  g.fillStyle = "#e9e2d0";
  for (const side of [1, -1]) {
    g.beginPath();
    g.moveTo(tx + ux * 9, ty + uy * 9);
    g.lineTo(tx + nx * 5 * side, ty + ny * 5 * side);
    g.lineTo(tx + ux * 2, ty + uy * 2);
    g.closePath(); g.fill();
  }
  // 화살촉 (위험)
  g.fillStyle = hot ? "#ff5a4d" : "#e6ecf2";
  g.beginPath();
  g.moveTo(x + ux * 2, y + uy * 2);
  g.lineTo(x - ux * 10 + nx * 5, y - uy * 10 + ny * 5);
  g.lineTo(x - ux * 10 - nx * 5, y - uy * 10 - ny * 5);
  g.closePath(); g.fill();
  g.strokeStyle = hot ? "rgba(255,90,77,0.9)" : "rgba(180,200,220,0.9)"; g.lineWidth = 1;
  g.stroke();
};

// ------------------------------ 메인 ------------------------------

const keyDir = (keys: Set<string>): Input => {
  const x = (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) - (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);
  const y = (keys.has("ArrowDown") || keys.has("KeyS") ? 1 : 0) - (keys.has("ArrowUp") || keys.has("KeyW") ? 1 : 0);
  const table: Record<string, Input> = { "0,0": 0, "0,-1": 1, "1,-1": 2, "1,0": 3, "1,1": 4, "0,1": 5, "-1,1": 6, "-1,0": 7, "-1,-1": 8 };
  return table[`${x},${y}`];
};

/** 끌기 벡터 → 8방향 */
const vecDir = (dx: number, dy: number): Input => {
  if (Math.hypot(dx, dy) < 14) return 0;
  const a = Math.atan2(dy, dx); // 오른쪽 0, 아래 +
  const k = Math.round(a / (Math.PI / 4)); // -4..4
  const map: Record<number, Input> = { 0: 3, 1: 4, 2: 5, 3: 6, 4: 7, [-4]: 7, [-3]: 8, [-2]: 1, [-1]: 2 };
  return map[k];
};

export default function BambooGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [countdown, setCountdown] = useState(3);
  const [result, setResult] = useState<Result | null>(null);
  const [period] = useState<"week" | "all">("week"); // 기록 게임은 이번 주 순위만 (월요일 0시 초기화)
  const [ranking, setRanking] = useState<RankRow[]>([]);
  const [me, setMe] = useState<(RankRow & { rank: number }) | null>(null);
  const { shown: shownRank, more: rankMore } = useRankPreview(ranking, period);
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);

  const phaseRef = useRef<Phase>("idle");
  const simRef = useRef<SimState | null>(null);
  const runsRef = useRef<InputRuns>([]);
  const keysRef = useRef(new Set<string>());
  const touchRef = useRef<{ id: number; ox: number; oy: number; x: number; y: number } | null>(null);
  const soundRef = useRef(true);
  const deathAtRef = useRef(0);
  const periodRef = useRef<"week" | "all">("week");
  periodRef.current = period;

  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };

  useEffect(() => {
    try { const s = localStorage.getItem(SOUND_KEY); if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; } } catch { /* 무시 */ }
  }, []);

  const loadRanking = useCallback(async (p: "week" | "all") => {
    const res = await fetch(`${API}?period=${p}`).catch(() => null);
    if (!res?.ok) return;
    const j = await res.json();
    setRanking(j.ranking ?? []);
    setMe(j.me ?? null);
  }, []);
  useEffect(() => { loadRanking(period); }, [period, loadRanking]);

  // ---------- 시작 / 끝 ----------
  const start = useCallback(async () => {
    if (busy || phaseRef.current === "countdown" || phaseRef.current === "playing") return;
    setBusy(true);
    try { ctxA().resume(); } catch { /* 무시 */ }
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "시작하지 못했어요.");
      simRef.current = createSim(j.seed);
      runsRef.current = [];
      setResult(null);
      setPhaseBoth("countdown");
      const t0 = performance.now();
      const tickCd = () => {
        const left = COUNTDOWN_MS - (performance.now() - t0);
        if (phaseRef.current !== "countdown") return;
        if (left <= 0) { setPhaseBoth("playing"); if (soundRef.current) playBeep(880); return; }
        const n = Math.ceil(left / 700);
        setCountdown(c => { if (c !== n && soundRef.current) playBeep(520); return n; });
        requestAnimationFrame(tickCd);
      };
      setCountdown(3);
      if (soundRef.current) playBeep(520);
      requestAnimationFrame(tickCd);
    } catch (err) {
      setResult({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const submit = useCallback(async () => {
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit", runs: runsRef.current }) });
      const j = await res.json();
      setResult(res.ok ? j : { error: j.error || "기록 저장에 실패했어요." });
      loadRanking(periodRef.current);
    } catch {
      setResult({ error: "기록 저장에 실패했어요." });
    }
  }, [loadRanking]);

  // ---------- 키보드 ----------
  useEffect(() => {
    const GAME_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"];
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (GAME_KEYS.includes(e.code) && phaseRef.current !== "idle") e.preventDefault();
      keysRef.current.add(e.code);
      if ((e.code === "Space" || e.code === "Enter") && (phaseRef.current === "idle" || (phaseRef.current === "dead" && performance.now() - deathAtRef.current > 700))) {
        e.preventDefault();
        start();
      }
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    const blur = () => keysRef.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [start]);

  // ---------- 터치 (누른 채 끌기) ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const toLocal = (t: Touch) => {
      const r = c.getBoundingClientRect();
      return { x: ((t.clientX - r.left) / r.width) * VIEW, y: ((t.clientY - r.top) / r.height) * VIEW };
    };
    const ts = (e: TouchEvent) => {
      if (phaseRef.current !== "playing" && phaseRef.current !== "countdown") return;
      e.preventDefault();
      const t = e.changedTouches[0];
      const p = toLocal(t);
      touchRef.current = { id: t.identifier, ox: p.x, oy: p.y, x: p.x, y: p.y };
    };
    const tm = (e: TouchEvent) => {
      const cur = touchRef.current;
      if (!cur) return;
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) if (t.identifier === cur.id) { const p = toLocal(t); cur.x = p.x; cur.y = p.y; }
    };
    const te = (e: TouchEvent) => {
      const cur = touchRef.current;
      if (cur && Array.from(e.changedTouches).some(t => t.identifier === cur.id)) touchRef.current = null;
    };
    c.addEventListener("touchstart", ts, { passive: false });
    c.addEventListener("touchmove", tm, { passive: false });
    c.addEventListener("touchend", te);
    c.addEventListener("touchcancel", te);
    return () => {
      c.removeEventListener("touchstart", ts); c.removeEventListener("touchmove", tm);
      c.removeEventListener("touchend", te); c.removeEventListener("touchcancel", te);
    };
  }, []);

  // ---------- 루프 (60틱 고정 + 그리기) ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    const bg = makeBackground();
    const leaves: Leaf[] = Array.from({ length: 16 }, () => ({
      x: Math.random() * VIEW, y: Math.random() * VIEW, vx: 8 + Math.random() * 14, vy: 14 + Math.random() * 16,
      a: Math.random() * 6, va: (Math.random() - 0.5) * 3, s: 4 + Math.random() * 4,
    }));
    const sparks: Spark[] = [];
    const warns: Warn[] = [];
    let acc = 0;
    let last = performance.now();
    let raf = 0;
    let lastWhoosh = 0;
    let shake = 0;
    let lastInput: Input = 0;

    const currentInput = (): Input => {
      const t = touchRef.current;
      if (t) return vecDir(t.x - t.ox, t.y - t.oy);
      return keyDir(keysRef.current);
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dtF = Math.min(0.1, (now - last) / 1000);
      last = now;
      const sim = simRef.current;

      // 고정 틱 진행 (탭이 잠깐 멈춰도 몰아서 따라잡지 않는다 → 한 프레임 최대 4틱)
      if (phaseRef.current === "playing" && sim) {
        acc += dtF;
        let steps = 0;
        while (acc >= DT && steps < 4 && !sim.dead) {
          const input = currentInput();
          lastInput = input;
          pushInput(runsRef.current, input);
          stepSim(sim, input);
          for (const sp of sim.spawned) {
            // 판 가장자리 진입 지점에 경고
            warns.push({ x: Math.max(PAD, Math.min(PAD + ARENA, sp.x + PAD)), y: Math.max(PAD, Math.min(PAD + ARENA, sp.y + PAD)), at: now });
          }
          if (sim.spawned.length && soundRef.current && now - lastWhoosh > 90) { lastWhoosh = now; playWhoosh(Math.min(1, 0.5 + sim.spawned.length * 0.12)); }
          acc -= DT;
          steps++;
        }
        if (steps === 4) acc = 0;
        if (sim.dead) {
          deathAtRef.current = now;
          shake = 14;
          for (let i = 0; i < 26; i++) {
            const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 160;
            sparks.push({ x: sim.px + PAD, y: sim.py + PAD, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.5, c: Math.random() < 0.5 ? "#e8c77a" : "#ff6b5b" });
          }
          if (soundRef.current) playHit();
          setPhaseBoth("dead");
          submit();
        }
      }

      // ---- 그리기 ----
      g.save();
      if (shake > 0) { g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.86; if (shake < 0.3) shake = 0; }
      g.drawImage(bg, 0, 0);

      // 바람에 날리는 댓잎
      for (const l of leaves) {
        l.x += l.vx * dtF; l.y += l.vy * dtF; l.a += l.va * dtF;
        if (l.x > VIEW + 10) l.x = -10;
        if (l.y > VIEW + 10) { l.y = -10; l.x = Math.random() * VIEW; }
        g.save();
        g.translate(l.x, l.y); g.rotate(l.a);
        g.fillStyle = "rgba(170,200,90,0.55)";
        g.beginPath(); g.ellipse(0, 0, l.s, l.s * 0.3, 0, 0, Math.PI * 2); g.fill();
        g.restore();
      }

      // 경고 표시
      for (let i = warns.length - 1; i >= 0; i--) {
        const w = warns[i];
        const age = (now - w.at) / 420;
        if (age >= 1) { warns.splice(i, 1); continue; }
        g.fillStyle = `rgba(255,70,60,${0.5 * (1 - age)})`;
        g.beginPath(); g.arc(w.x, w.y, 6 + age * 10, 0, Math.PI * 2); g.fill();
      }

      if (sim) {
        const px = sim.px + PAD, py = sim.py + PAD;
        drawPlayer(g, px, py, now, lastInput !== 0 && phaseRef.current === "playing", sim.dead);
        // 화살 (DT 사이 시간만큼 앞으로 그려서 부드럽게)
        const lead = phaseRef.current === "playing" ? acc : 0;
        for (const a of sim.arrows) {
          const hot = Math.hypot(a.x - sim.px, a.y - sim.py) < 70;
          drawArrow(g, a.x + PAD + a.vx * lead, a.y + PAD + a.vy * lead, a.vx, a.vy, hot && !sim.dead);
        }
      } else {
        drawPlayer(g, VIEW / 2, VIEW / 2, now, false, false);
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life -= dtF;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        s.x += s.vx * dtF; s.y += s.vy * dtF; s.vx *= 0.94; s.vy *= 0.94;
        g.fillStyle = s.c; g.globalAlpha = Math.min(1, s.life * 1.6);
        g.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
        g.globalAlpha = 1;
      }

      // 터치 조이스틱
      const t = touchRef.current;
      if (t) {
        g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2;
        g.beginPath(); g.arc(t.ox, t.oy, 34, 0, Math.PI * 2); g.stroke();
        const dx = t.x - t.ox, dy = t.y - t.oy, l = Math.hypot(dx, dy), k = l > 34 ? 34 / l : 1;
        g.fillStyle = "rgba(255,255,255,0.45)";
        g.beginPath(); g.arc(t.ox + dx * k, t.oy + dy * k, 13, 0, Math.PI * 2); g.fill();
      }

      // 시간
      if (sim && phaseRef.current !== "idle") {
        const sec = (sim.tick / TICK_HZ).toFixed(2);
        g.font = "800 34px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        g.textAlign = "center";
        g.lineWidth = 5; g.strokeStyle = "rgba(0,0,0,0.55)";
        g.strokeText(sec, VIEW / 2, 40);
        g.fillStyle = sim.dead ? "#ff6b5b" : "#fff6dc";
        g.fillText(sec, VIEW / 2, 40);
      }
      if (sim?.dead) {
        const age = (now - deathAtRef.current) / 400;
        if (age < 1) { g.fillStyle = `rgba(255,40,30,${0.35 * (1 - age)})`; g.fillRect(0, 0, VIEW, VIEW); }
      }
      g.restore();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [submit]);

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });

  const lastTime = simRef.current ? ticksToMs(simRef.current.tick) : 0;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>🎋 죽림고수</h2>
          <p className={styles.sub}>
            대나무숲에서 사방으로 날아오는 화살을 피해 최대한 오래 버티세요. <b>화살촉</b>에만 맞지 않으면 돼요.
            방향키·WASD로 움직이고, 폰에서는 화면을 누른 채 끌면 움직여요.
          </p>
        </div>
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>

      <div className={styles.layout}>
        <div className={styles.stage}>
          <canvas ref={canvasRef} width={VIEW} height={VIEW} className={styles.canvas} />

          {phase === "idle" && (
            <div className={styles.overlay}>
              <b className={styles.big}>죽림고수</b>
              <span>날아오는 화살을 피해 오래 버티기</span>
              <button className="btn-primary" onClick={start} disabled={busy}>▶ 시작 <small>(Space)</small></button>
            </div>
          )}
          {phase === "countdown" && <div className={styles.count} key={countdown}>{countdown}</div>}
          {phase === "dead" && (
            <div className={styles.overlay}>
              <span className={styles.label}>버틴 시간</span>
              <b className={styles.big}>{fmtSurvive(lastTime)}</b>
              {!result && <span className={styles.muted}>기록 확인 중…</span>}
              {result && "error" in result && <span className={styles.err}>{result.error}</span>}
              {result && !("error" in result) && (
                <span className={styles.muted}>
                  {result.isNewBest ? <em className={styles.newBest}>🎉 내 최고 기록!</em> : <>내 최고 {fmtSurvive(result.best)}</>}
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
                <b className={styles.time}>{fmtSurvive(r.timeMs)}</b>
              </li>
            ))}
          </ol>
          {rankMore}
          {me && me.rank > shownRank.length && (
            <div className={styles.myRow}>내 순위 {me.rank}위 · {fmtSurvive(me.timeMs)}</div>
          )}
          <p className={styles.tip}>판정은 화살촉 끝과 몸 가운데 점이에요. 화살대나 깃은 스쳐도 괜찮아요. 시간이 지날수록 화살이 빨라지고 많아져요.</p>
          <WeeklyRewardFooter game="bamboo" />
        </aside>
      </div>
    </div>
  );
}
