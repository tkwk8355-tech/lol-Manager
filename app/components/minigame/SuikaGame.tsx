"use client";

// =============================================================
// 미니게임: 수박게임 (누적 점수 랭킹)
// - 같은 과일 두 개가 닿으면 다음 과일로 합쳐지고, 합쳐질 때마다 1 · 3 · 6 · … · 66점이 쌓인다.
//   수박 + 수박은 66점을 주고 둘 다 사라진다. 위쪽 점선 위로 2초 넘게 넘치면 게임 오버. 시간 제한 없음.
// - 마우스를 움직여 위치를 고르고 클릭해서 떨어뜨린다. 폰은 끌어서 고르고 손을 떼면 떨어진다. 키보드 ←/→ · Space.
// - 판은 1초 60틱 고정으로 돌고, 떨어뜨린 [틱, x] 기록을 서버에 보내면 서버가 같은 시드로 다시 돌려 점수를 확인한다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import ProfileName from "../ProfileName";
import styles from "./SuikaGame.module.css";
import { WeeklyRewardFooter, useRankPreview } from "./RankPreview";
import rp from "./RankPreview.module.css";
import {
  BOX_H, BOX_W, COUNTDOWN_MS, DROP_Y, FRUITS, LINE_Y, MAX_LEVEL, TICK_HZ, canDrop, clampDropX, createSim, currentLevel,
  mergeScore, nextLevel, stepSim, type Drops, type SimState,
} from "@/lib/suikaShared";

const API = "/api/minigame/suika";
const FRAME = 22; // 통 테두리
const TOP = 8;
const VIEW_W = BOX_W + FRAME * 2;
const VIEW_H = BOX_H + FRAME + TOP;
const SOUND_KEY = "suika-sound";
const TICK_MS = 1000 / TICK_HZ;

type Phase = "idle" | "countdown" | "playing" | "over";
type RankRow = { userId: number; nickname: string; score: number };
type Result = { score: number; best: number; isNewBest: boolean; weekRank: number | null } | { error: string; retry?: boolean };
type Pop = { x: number; y: number; text: string; born: number; big: boolean };
type Bit = { x: number; y: number; vx: number; vy: number; life: number; c: string };

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const ctxA = () => (audioCtx ??= new AudioContext());
const tone = (f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0) => {
  try {
    const ctx = ctxA();
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* 무시 */ }
};
const sfx = {
  drop: () => tone(300, 160, 0.12, 0.08, "triangle"),
  merge: (level: number) => tone(420 + level * 60, 700 + level * 80, 0.16, 0.1, "sine"),
  melon: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.22, 0.09, "triangle", i * 0.08)); },
  beep: (f: number) => tone(f, f, 0.15, 0.08, "triangle"),
  over: () => { tone(400, 120, 0.6, 0.12, "sawtooth"); },
};

// ------------------------------ 과일 그리기 ------------------------------

const lighten = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(c + (255 - c) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
const darken = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(c * (1 - k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

/** 과일 하나 (모두 코드로 그림). x, y = 가운데 */
export const drawFruit = (g: CanvasRenderingContext2D, level: number, x: number, y: number, r: number, alpha = 1) => {
  const f = FRUITS[level];
  g.save();
  g.globalAlpha = alpha;
  // 몸통
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  grad.addColorStop(0, lighten(f.color, 0.45));
  grad.addColorStop(0.65, f.color);
  grad.addColorStop(1, darken(f.color, 0.25));
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();

  // 과일별 무늬
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  if (level === 1) { // 딸기 씨
    g.fillStyle = "#ffe9a0";
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4, d = r * (0.25 + (i % 3) * 0.22);
      g.beginPath(); g.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d + r * 0.1, r * 0.05, r * 0.08, a, 0, Math.PI * 2); g.fill();
    }
  } else if (level === 2) { // 포도 알
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (const [dx, dy] of [[-0.35, -0.2], [0.35, -0.2], [0, 0.15], [-0.3, 0.45], [0.3, 0.45], [0, -0.5]]) {
      g.beginPath(); g.arc(x + dx * r, y + dy * r, r * 0.3, 0, Math.PI * 2); g.fill();
    }
  } else if (level === 3) { // 한라봉 꼭지 혹
    g.fillStyle = darken(f.color, 0.05);
    g.beginPath(); g.arc(x, y - r * 0.85, r * 0.32, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,0.12)";
    for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(x + Math.cos(i * 1.7) * r * 0.6, y + Math.sin(i * 2.3) * r * 0.6, r * 0.04, 0, Math.PI * 2); g.fill(); }
  } else if (level === 7) { // 복숭아 골
    g.strokeStyle = "rgba(220,90,110,0.45)"; g.lineWidth = r * 0.06;
    g.beginPath(); g.moveTo(x - r * 0.05, y - r); g.quadraticCurveTo(x - r * 0.35, y, x + r * 0.05, y + r); g.stroke();
    g.fillStyle = "rgba(255,80,110,0.18)";
    g.beginPath(); g.arc(x + r * 0.35, y + r * 0.2, r * 0.55, 0, Math.PI * 2); g.fill();
  } else if (level === 8) { // 파인애플 격자
    g.strokeStyle = "rgba(150,100,10,0.5)"; g.lineWidth = r * 0.04;
    for (let k = -3; k <= 3; k++) {
      g.beginPath(); g.moveTo(x + k * r * 0.4 - r, y - r); g.lineTo(x + k * r * 0.4 + r, y + r); g.stroke();
      g.beginPath(); g.moveTo(x + k * r * 0.4 + r, y - r); g.lineTo(x + k * r * 0.4 - r, y + r); g.stroke();
    }
  } else if (level === 9) { // 멜론 그물
    g.strokeStyle = "rgba(240,255,220,0.55)"; g.lineWidth = r * 0.025;
    for (let i = 0; i < 9; i++) {
      g.beginPath(); g.moveTo(x - r + i * r * 0.25, y - r); g.quadraticCurveTo(x - r * 0.4 + i * r * 0.2, y, x - r + i * r * 0.25 + r * 0.3, y + r); g.stroke();
      g.beginPath(); g.moveTo(x - r, y - r + i * r * 0.25); g.quadraticCurveTo(x, y - r * 0.6 + i * r * 0.22, x + r, y - r + i * r * 0.25 + r * 0.2); g.stroke();
    }
  } else if (level === 10) { // 수박 줄무늬
    g.strokeStyle = "#174f22"; g.lineWidth = r * 0.12; g.lineCap = "round";
    for (let k = -2; k <= 2; k++) {
      g.beginPath(); g.moveTo(x + k * r * 0.42, y - r * 1.05);
      g.bezierCurveTo(x + k * r * 0.42 + r * 0.18, y - r * 0.4, x + k * r * 0.42 - r * 0.18, y + r * 0.4, x + k * r * 0.42, y + r * 1.05); g.stroke();
    }
  }
  g.restore();

  // 꼭지 · 잎
  if (level === 0) { // 체리 꼭지
    g.strokeStyle = "#5b7b2a"; g.lineWidth = Math.max(1.5, r * 0.12);
    g.beginPath(); g.moveTo(x, y - r * 0.8); g.quadraticCurveTo(x + r * 0.2, y - r * 1.5, x + r * 0.7, y - r * 1.7); g.stroke();
  } else if (level === 1 || level === 4 || level === 5 || level === 6) {
    g.fillStyle = level === 1 ? "#3fae4a" : level === 4 ? "#4a7a2a" : "#4caf50";
    if (level === 1 || level === 4) { // 꼭지 잎 왕관
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.5;
        g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.25, y - r * 0.85 + Math.sin(a) * r * 0.1, r * 0.28, r * 0.1, a, 0, Math.PI * 2); g.fill();
      }
    } else { // 사과 · 배 줄기 + 잎
      g.strokeStyle = "#6b4a2a"; g.lineWidth = r * 0.07;
      g.beginPath(); g.moveTo(x, y - r * 0.8); g.lineTo(x + r * 0.05, y - r * 1.1); g.stroke();
      g.beginPath(); g.ellipse(x + r * 0.28, y - r * 1.02, r * 0.24, r * 0.1, -0.5, 0, Math.PI * 2); g.fill();
    }
  } else if (level === 8) { // 파인애플 잎
    g.fillStyle = "#3b9a3b";
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.35;
      g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.45, y - r * 0.85 + Math.sin(a) * r * 0.35, r * 0.32, r * 0.08, a, 0, Math.PI * 2); g.fill();
    }
  }

  // 반짝임 + 얼굴
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.beginPath(); g.ellipse(x - r * 0.4, y - r * 0.45, r * 0.22, r * 0.13, -0.7, 0, Math.PI * 2); g.fill();
  if (r >= 20) {
    const ey = y + r * 0.05, ex = r * 0.28, er = Math.max(1.6, r * 0.075);
    g.fillStyle = "#2a1a14";
    g.beginPath(); g.arc(x - ex, ey, er, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + ex, ey, er, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#2a1a14"; g.lineWidth = Math.max(1.2, r * 0.045); g.lineCap = "round";
    g.beginPath(); g.arc(x, ey + r * 0.08, r * 0.12, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
    g.fillStyle = "rgba(255,110,130,0.35)";
    g.beginPath(); g.ellipse(x - ex - r * 0.1, ey + r * 0.16, r * 0.1, r * 0.06, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + ex + r * 0.1, ey + r * 0.16, r * 0.1, r * 0.06, 0, 0, Math.PI * 2); g.fill();
  }
  g.restore();
};

/** 작은 과일 아이콘 (다음 과일 · 진화표) */
function FruitIcon({ level, size }: { level: number; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr; c.height = size * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, size, size);
    drawFruit(g, level, size / 2, size / 2 + size * 0.06, size * 0.38);
  }, [level, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-label={FRUITS[level].name} />;
}

// ------------------------------ 메인 ------------------------------

export default function SuikaGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [countdown, setCountdown] = useState(2);
  const [result, setResult] = useState<Result | null>(null);
  const [ranking, setRanking] = useState<RankRow[]>([]);
  const [me, setMe] = useState<(RankRow & { rank: number }) | null>(null);
  const { shown: shownRank, more: rankMore } = useRankPreview(ranking, "week");
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hud, setHud] = useState({ score: 0, next: 0, cur: 0 });
  const phaseRef = useRef<Phase>("idle");
  const simRef = useRef<SimState | null>(null);
  const dropsRef = useRef<Drops>([]);
  const aimRef = useRef(BOX_W / 2);
  const wantDropRef = useRef(false);
  const keysRef = useRef(new Set<string>());
  const soundRef = useRef(true);
  const overAtRef = useRef(0);
  const popsRef = useRef<Pop[]>([]);
  const bitsRef = useRef<Bit[]>([]);
  const shakeRef = useRef(0);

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

  const start = useCallback(async () => {
    if (busy || phaseRef.current === "countdown" || phaseRef.current === "playing") return;
    setBusy(true);
    try { ctxA().resume(); } catch { /* 무시 */ }
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "시작하지 못했어요.");
      const sim = createSim(j.seed);
      simRef.current = sim;
      dropsRef.current = [];
      popsRef.current = [];
      bitsRef.current = [];
      wantDropRef.current = false;
      setHud({ score: 0, cur: currentLevel(sim), next: nextLevel(sim) });
      setResult(null);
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
      setCountdown(2);
      if (soundRef.current) sfx.beep(520);
      requestAnimationFrame(tickCd);
    } catch (err) {
      setResult({ error: (err as Error).message });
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
  const submit = useCallback(async (endTick: number) => {
    sentRef.current = JSON.stringify({ action: "submit", drops: dropsRef.current, endTick });
    await send();
  }, [send]);

  // ---------- 마우스 · 터치 ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const toBoxX = (clientX: number) => {
      const r = c.getBoundingClientRect();
      return ((clientX - r.left) / r.width) * VIEW_W - FRAME;
    };
    let touching = false;
    const move = (e: PointerEvent) => {
      if (phaseRef.current !== "playing" && phaseRef.current !== "countdown") return;
      if (e.pointerType !== "mouse" && !touching) return;
      aimRef.current = toBoxX(e.clientX);
    };
    const down = (e: PointerEvent) => {
      if (phaseRef.current !== "playing" && phaseRef.current !== "countdown") return;
      e.preventDefault();
      aimRef.current = toBoxX(e.clientX);
      if (e.pointerType === "mouse") { if (e.button === 0) wantDropRef.current = true; return; }
      touching = true;
      c.setPointerCapture(e.pointerId);
    };
    const up = (e: PointerEvent) => {
      if (!touching || e.pointerType === "mouse") return;
      touching = false;
      aimRef.current = toBoxX(e.clientX);
      wantDropRef.current = true;
    };
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", () => { touching = false; });
    return () => { c.removeEventListener("pointermove", move); c.removeEventListener("pointerdown", down); c.removeEventListener("pointerup", up); };
  }, []);

  // ---------- 키보드 ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const p = phaseRef.current;
      if ((e.code === "Space" || e.code === "Enter") && (p === "idle" || (p === "over" && performance.now() - overAtRef.current > 900))) {
        e.preventDefault(); start(); return;
      }
      if (p !== "playing") return;
      if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "Space", "ArrowDown", "KeyS"].includes(e.code)) e.preventDefault();
      if ((e.code === "Space" || e.code === "ArrowDown" || e.code === "KeyS") && !e.repeat) wantDropRef.current = true;
      keysRef.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    const blur = () => keysRef.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [start]);

  // ---------- 판 돌리기 + 그리기 ----------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    let raf = 0;
    let acc = 0;
    let last = performance.now();

    // 대기 화면: 과일이 쌓여 있는 모습
    const demo = createSim(20261130);
    for (let i = 0; i < 1500; i++) {
      let x: number | null = null;
      if (i % 40 === 0 && i < 900) x = clampDropX(80 + ((i * 37) % 440), currentLevel(demo));
      stepSim(demo, x);
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - last);
      last = now;
      const playing = phaseRef.current === "playing";
      const sim = simRef.current && phaseRef.current !== "idle" ? simRef.current : demo;

      // 키보드로 조준
      const k = keysRef.current;
      const dir = (k.has("ArrowRight") || k.has("KeyD") ? 1 : 0) - (k.has("ArrowLeft") || k.has("KeyA") ? 1 : 0);
      if (dir && playing) aimRef.current += dir * dt * 0.55;

      if (playing && !sim.over) {
        acc += dt;
        while (acc >= TICK_MS && !sim.over) {
          acc -= TICK_MS;
          let x: number | null = null;
          // 누른 게 아직 준비 전이면 준비되는 순간 떨어뜨린다
          if (wantDropRef.current && canDrop(sim)) { x = clampDropX(aimRef.current, currentLevel(sim)); wantDropRef.current = false; }
          const tick = sim.tick;
          const ok = stepSim(sim, x);
          if (ok && x !== null) {
            dropsRef.current.push([tick, x]);
            if (soundRef.current) sfx.drop();
            setHud({ score: sim.score, cur: currentLevel(sim), next: nextLevel(sim) });
          }
          for (const m of sim.merges) {
            popsRef.current.push({ x: m.x, y: m.y, text: `+${m.score}`, born: now, big: m.vanish || m.level >= 8 });
            const color = FRUITS[m.vanish ? MAX_LEVEL : m.level].color;
            const n = m.vanish ? 60 : 8 + m.level * 2;
            for (let i = 0; i < n; i++) {
              const a = Math.random() * Math.PI * 2, sp = (m.vanish ? 6 : 2) + Math.random() * (m.vanish ? 8 : 3);
              bitsRef.current.push({ x: m.x, y: m.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, life: 0.6 + Math.random() * 0.6, c: Math.random() < 0.3 ? "#fff6c8" : color });
            }
            if (m.vanish) shakeRef.current = 1;
            if (soundRef.current) (m.vanish ? sfx.melon() : sfx.merge(m.level));
          }
          if (sim.merges.length) setHud({ score: sim.score, cur: currentLevel(sim), next: nextLevel(sim) });
          if (sim.over) {
            overAtRef.current = performance.now();
            setPhaseBoth("over");
            if (soundRef.current) sfx.over();
            submit(sim.tick);
          }
        }
      } else acc = 0;
      const alpha = playing && !sim.over ? acc / TICK_MS : 1;

      // ----- 그리기 -----
      g.save();
      g.clearRect(0, 0, VIEW_W, VIEW_H);
      if (shakeRef.current > 0) {
        shakeRef.current = Math.max(0, shakeRef.current - dt / 500);
        const s = shakeRef.current * 8;
        g.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      }
      // 배경 + 통
      const bg = g.createLinearGradient(0, 0, 0, VIEW_H);
      bg.addColorStop(0, "#fff3d6"); bg.addColorStop(1, "#ffd9a8");
      g.fillStyle = bg; g.fillRect(0, 0, VIEW_W, VIEW_H);
      g.fillStyle = "#e8b878";
      g.fillRect(0, TOP, FRAME, BOX_H);
      g.fillRect(VIEW_W - FRAME, TOP, FRAME, BOX_H);
      g.fillRect(0, TOP + BOX_H, VIEW_W, FRAME);
      g.fillStyle = "#d39a55";
      g.fillRect(FRAME - 4, TOP, 4, BOX_H);
      g.fillRect(VIEW_W - FRAME, TOP, 4, BOX_H);
      g.fillRect(FRAME - 4, TOP + BOX_H, BOX_W + 8, 4);
      g.fillStyle = "rgba(255,255,255,0.45)";
      g.fillRect(FRAME, TOP, BOX_W, BOX_H);

      g.translate(FRAME, TOP);
      // 점선 (넘칠 것 같으면 빨갛게 깜빡)
      const danger = sim.fruits.some(f => f.over > 0);
      const blink = danger && Math.floor(now / 180) % 2 === 0;
      g.strokeStyle = blink ? "#ff3b30" : danger ? "rgba(255,59,48,0.7)" : "rgba(180,110,50,0.55)";
      g.lineWidth = danger ? 3 : 2;
      g.setLineDash([12, 10]);
      g.beginPath(); g.moveTo(0, LINE_Y); g.lineTo(BOX_W, LINE_Y); g.stroke();
      g.setLineDash([]);

      // 조준선 + 들고 있는 과일
      if (phaseRef.current === "playing" || phaseRef.current === "countdown") {
        const lv = currentLevel(sim);
        const x = clampDropX(aimRef.current, lv);
        const ready = canDrop(sim);
        g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = 2; g.setLineDash([4, 8]);
        g.beginPath(); g.moveTo(x, DROP_Y); g.lineTo(x, BOX_H); g.stroke(); g.setLineDash([]);
        if (ready) drawFruit(g, lv, x, DROP_Y, FRUITS[lv].r);
      }

      // 과일 (틱 사이를 부드럽게)
      for (const f of sim.fruits) {
        const x = f.px + (f.x - f.px) * alpha, y = f.py + (f.y - f.py) * alpha;
        const r = FRUITS[f.level].r;
        const grow = f.age < 8 ? 0.75 + f.age * 0.03 : 1; // 합쳐져서 막 생긴 과일은 살짝 커지며 등장
        drawFruit(g, f.level, x, y, r * Math.min(1, grow));
        if (f.over > 0) { g.strokeStyle = `rgba(255,59,48,${0.3 + (f.over / 120) * 0.7})`; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.stroke(); }
      }

      // 효과
      const dtS = dt / 1000;
      const bits = bitsRef.current;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.life -= dtS;
        if (b.life <= 0) { bits.splice(i, 1); continue; }
        b.x += b.vx; b.y += b.vy; b.vy += 0.25; b.vx *= 0.97;
        g.globalAlpha = Math.min(1, b.life * 2);
        g.fillStyle = b.c;
        g.beginPath(); g.arc(b.x, b.y, 3.2, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      const pops = popsRef.current;
      for (let i = pops.length - 1; i >= 0; i--) {
        const p = pops[i];
        const age = (now - p.born) / 900;
        if (age >= 1) { pops.splice(i, 1); continue; }
        g.globalAlpha = 1 - age;
        g.font = `900 ${p.big ? 40 : 24}px ui-rounded, system-ui, sans-serif`;
        g.textAlign = "center";
        g.lineWidth = 5; g.strokeStyle = "rgba(90,40,10,0.6)";
        g.strokeText(p.text, p.x, p.y - age * 50);
        g.fillStyle = p.big ? "#ffd34d" : "#fff";
        g.fillText(p.text, p.x, p.y - age * 50);
      }
      g.globalAlpha = 1;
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

  const active = phase === "playing" || phase === "countdown" || phase === "over";

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>🍉 수박게임</h2>
          <p className={styles.sub}>
            같은 과일 두 개를 붙이면 다음 과일로 합쳐져요. 합칠 때마다 점수가 쌓이고, <b>수박 + 수박</b>은 66점을 주고 사라져요.
            위쪽 점선 위로 과일이 넘치면 끝. 마우스로 고르고 클릭 (←/→ · Space), 폰은 끌었다 떼면 떨어져요.
          </p>
        </div>
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>

      <div className={styles.layout}>
        <div className={styles.stage}>
          <canvas ref={canvasRef} width={VIEW_W} height={VIEW_H} className={styles.canvas} />
          {phase === "idle" && (
            <div className={styles.overlay}>
              <b className={styles.big}>수박게임</b>
              <span>과일을 합쳐서 수박을 만들어 보세요!</span>
              <button className="btn-primary" onClick={start} disabled={busy}>▶ 시작 <small>(Space)</small></button>
            </div>
          )}
          {phase === "countdown" && <div className={styles.count} key={countdown}>{countdown}</div>}
          {phase === "over" && (
            <div className={styles.overlay}>
              <span className={styles.label}>게임 오버</span>
              <b className={styles.big}>{hud.score.toLocaleString()}점</b>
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

        <div className={styles.side}>
          <div className={`ui-card ${styles.info}`}>
            <div className={styles.scoreBox}>
              <span>점수</span>
              <b>{active ? hud.score.toLocaleString() : 0}</b>
            </div>
            <div className={styles.nextBox}>
              <span>다음 과일</span>
              {active ? <FruitIcon level={hud.next} size={56} /> : <div style={{ width: 56, height: 56 }} />}
              {active && <small>{FRUITS[hud.next].name}</small>}
            </div>
          </div>
          <div className={`ui-card ${styles.chart}`}>
            <b className={styles.chartTitle}>과일 진화 · 합칠 때 점수</b>
            <ol className={styles.evo}>
              {FRUITS.map((f, i) => (
                <li key={f.name} title={`${f.name} 두 개 → ${i === MAX_LEVEL ? "사라짐" : FRUITS[i + 1].name}`}>
                  <FruitIcon level={i} size={30} />
                  <span>{f.name}</span>
                  <em>+{mergeScore(i)}</em>
                </li>
              ))}
            </ol>
            <p className={styles.tip}>떨어지는 과일은 체리 ~ 감 중에서 무작위예요. 작은 과일부터 차근차근 키우면 점수가 훨씬 많이 쌓여요.</p>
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
            <WeeklyRewardFooter game="suika" />
          </aside>
        </div>
      </div>
    </div>
  );
}
