// =============================================================
// 틀린그림 찾기: 장면 그리기 (캔버스, 600 × 450 좌표)
// 장면 데이터는 lib/spotShared.ts 가 만든다. 여기서는 모양만 그린다.
// =============================================================

import { PALETTES, SPOT_H, SPOT_W, buildingWindows, type SpotObj, type SpotScene } from "@/lib/spotShared";

type Ctx = CanvasRenderingContext2D;

const SKIES: Record<string, [string, string][]> = {
  meadow: [["#7ec8ff", "#d8f1ff"], ["#8fb8ff", "#ffe3c4"], ["#6fd0e8", "#e9fbff"]],
  sea: [["#5fb6ff", "#cdeeff"], ["#ff9e7a", "#ffe1b8"], ["#7ab8ff", "#f0f8ff"]],
  night: [["#0b1030", "#2a2560"], ["#10163a", "#3b2a5c"], ["#081624", "#1f3b5c"]],
  winter: [["#9ec9ff", "#eaf4ff"], ["#c3b6ff", "#ffe6f0"], ["#8fd3e8", "#f4fbff"]],
  space: [["#05061a", "#1d1450"], ["#0a0322", "#3a1350"], ["#020b1c", "#0f3550"]],
};

/** 장식용 점(눈 · 먼 별): 두 그림이 똑같아야 해서 장면 값으로 정해지는 난수를 쓴다 */
const decor = (seed: number, n: number, f: (x: number, y: number, k: number) => void) => {
  let v = (seed * 9301 + 49297) % 233280;
  const next = () => { v = (v * 9301 + 49297) % 233280; return v / 233280; };
  for (let k = 0; k < n; k++) f(next() * SPOT_W, next() * SPOT_H, next());
};

const circle = (c: Ctx, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

// ------------------------------ 배경 ------------------------------

const drawBackground = (c: Ctx, s: SpotScene) => {
  const [skyA, skyB] = SKIES[s.theme][s.bg[0] % 3];
  const g = c.createLinearGradient(0, 0, 0, SPOT_H);
  g.addColorStop(0, skyA); g.addColorStop(0.6, skyB);
  c.fillStyle = g; c.fillRect(0, 0, SPOT_W, SPOT_H);
  const phase = s.bg[3] / 1000 * Math.PI * 2;

  if (s.theme === "meadow") {
    // 먼 언덕
    c.fillStyle = "#9fd88a";
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, s.bg[1] - 30 * Math.sin(x / 110 + phase) - 10);
    c.lineTo(SPOT_W, SPOT_H); c.fill();
    // 앞 들판
    const gg = c.createLinearGradient(0, 255, 0, SPOT_H);
    gg.addColorStop(0, "#6cc24a"); gg.addColorStop(1, "#3f9a35");
    c.fillStyle = gg;
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, 262 + 8 * Math.sin(x / 70 + phase * 2));
    c.lineTo(SPOT_W, SPOT_H); c.fill();
    // 오솔길
    c.fillStyle = "#d9c08a";
    c.beginPath(); c.moveTo(270, SPOT_H); c.quadraticCurveTo(300 + 60 * Math.sin(phase), 360, 300, 300); c.lineTo(316, 300);
    c.quadraticCurveTo(330 + 60 * Math.sin(phase), 360, 340, SPOT_H); c.fill();
  } else if (s.theme === "sea") {
    const horizon = s.bg[1];
    const sg = c.createLinearGradient(0, horizon, 0, SPOT_H);
    sg.addColorStop(0, "#2f8fd8"); sg.addColorStop(1, "#0d4f8a");
    c.fillStyle = sg; c.fillRect(0, horizon, SPOT_W, SPOT_H - horizon);
    // 물결
    c.strokeStyle = "rgba(255, 255, 255, 0.35)"; c.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const y = horizon + 10 + k * 7;
      c.beginPath();
      for (let x = (k * 37) % 90; x < SPOT_W; x += 90) { c.moveTo(x, y); c.quadraticCurveTo(x + 10, y - 4, x + 20, y); }
      c.stroke();
    }
    // 모래 바닥
    c.fillStyle = "#e8cf94";
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, s.bg[2] + 8 * Math.sin(x / 60 + phase));
    c.lineTo(SPOT_W, SPOT_H); c.fill();
  } else if (s.theme === "winter") {
    c.fillStyle = "#dfe9f7";
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, s.bg[1] - 30 * Math.sin(x / 120 + phase) - 10);
    c.lineTo(SPOT_W, SPOT_H); c.fill();
    const gg = c.createLinearGradient(0, 255, 0, SPOT_H);
    gg.addColorStop(0, "#ffffff"); gg.addColorStop(1, "#cfe0f5");
    c.fillStyle = gg;
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, 262 + 8 * Math.sin(x / 70 + phase * 2));
    c.lineTo(SPOT_W, SPOT_H); c.fill();
    // 얼어붙은 연못
    c.fillStyle = "#b9dcf2";
    c.beginPath(); c.ellipse(120 + (s.bg[3] % 360), 395, 70, 16, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255, 255, 255, 0.85)";
    decor(s.bg[3], 70, (x, y, k) => circle(c, x, y * 0.62, 1 + k * 1.6));
  } else if (s.theme === "space") {
    decor(s.bg[3], 110, (x, y, k) => { c.fillStyle = `rgba(255, 255, 255, ${0.3 + k * 0.6})`; circle(c, x, y * 0.82, 0.6 + k * 1.1); });
    const neb = c.createRadialGradient(150 + (s.bg[3] % 300), 140, 10, 150 + (s.bg[3] % 300), 140, 190);
    neb.addColorStop(0, "rgba(170, 90, 255, 0.28)"); neb.addColorStop(1, "rgba(170, 90, 255, 0)");
    c.fillStyle = neb; c.fillRect(0, 0, SPOT_W, SPOT_H);
    // 달 표면
    const mg = c.createLinearGradient(0, s.bg[1], 0, SPOT_H);
    mg.addColorStop(0, "#9aa0ad"); mg.addColorStop(1, "#5d6370");
    c.fillStyle = mg;
    c.beginPath(); c.moveTo(0, SPOT_H);
    for (let x = 0; x <= SPOT_W; x += 10) c.lineTo(x, s.bg[1] + 10 * Math.sin(x / 90 + phase));
    c.lineTo(SPOT_W, SPOT_H); c.fill();
    c.fillStyle = "rgba(0, 0, 0, 0.18)";
    decor(s.bg[3] + 7, 7, (x, y, k) => { c.beginPath(); c.ellipse(x, s.bg[1] + 25 + (y / SPOT_H) * 50, 14 + k * 16, 4 + k * 4, 0, 0, Math.PI * 2); c.fill(); });
  } else {
    // 밤: 땅 · 길
    c.fillStyle = "#1c2233"; c.fillRect(0, 360, SPOT_W, SPOT_H - 360);
    c.fillStyle = "#2c3347"; c.fillRect(0, 412, SPOT_W, 38);
    c.fillStyle = "#e9d27a";
    for (let x = 10; x < SPOT_W; x += 60) c.fillRect(x, 429, 30, 4);
  }
};

// ------------------------------ 물체 ------------------------------

const drawObj = (c: Ctx, o: SpotObj, theme: string) => {
  if (o.s <= 0) return;
  const s = o.s, P = PALETTES;
  c.save();
  if (o.flip) { c.translate(o.x * 2, 0); c.scale(-1, 1); }
  const x = o.x, y = o.y;
  switch (o.kind) {
    case "tree": {
      c.fillStyle = "#7a4b2a"; c.fillRect(x - s * 0.12, y - s * 0.95, s * 0.24, s * 0.95);
      const col = P.tree[o.c % P.tree.length];
      c.fillStyle = shade(col, -0.2);
      circle(c, x - s * 0.38, y - s * 0.95, s * 0.42); circle(c, x + s * 0.38, y - s * 0.95, s * 0.42);
      c.fillStyle = col; circle(c, x, y - s * 1.25, s * 0.55);
      c.fillStyle = shade(col, 0.25); circle(c, x - s * 0.15, y - s * 1.4, s * 0.2);
      if (o.v) { c.fillStyle = "#e5262c"; circle(c, x - s * 0.3, y - s * 1.05, s * 0.09); circle(c, x + s * 0.25, y - s * 1.3, s * 0.09); circle(c, x + s * 0.4, y - s * 0.85, s * 0.09); }
      break;
    }
    case "pine": {
      c.fillStyle = "#5b3a22"; c.fillRect(x - s * 0.1, y - s * 0.35, s * 0.2, s * 0.35);
      const col = P.pine[o.c % P.pine.length];
      for (let k = 0; k < 3; k++) {
        c.fillStyle = k % 2 ? shade(col, 0.12) : col;
        const top = y - s * 2 + k * s * 0.45, w = s * (0.55 + k * 0.2);
        c.beginPath(); c.moveTo(x, top); c.lineTo(x - w, top + s * 0.9); c.lineTo(x + w, top + s * 0.9); c.fill();
        if (theme === "winter") {
          c.fillStyle = "#ffffff";
          c.beginPath(); c.moveTo(x, top); c.lineTo(x - w * 0.45, top + s * 0.4); c.lineTo(x + w * 0.45, top + s * 0.4); c.fill();
        }
      }
      break;
    }
    case "house": {
      const w = s * 1.5, h = s * 0.85;
      c.fillStyle = "#f4e1c1"; c.fillRect(x - w / 2, y - h, w, h);
      if (o.v) { c.fillStyle = "#8d5a3b"; c.fillRect(x + w * 0.18, y - h - s * 0.75, s * 0.22, s * 0.5); }
      c.fillStyle = P.roof[o.c % P.roof.length];
      c.beginPath(); c.moveTo(x - w / 2 - 6, y - h); c.lineTo(x, y - h - s * 0.75); c.lineTo(x + w / 2 + 6, y - h); c.fill();
      if (theme === "winter") {
        c.fillStyle = "#ffffff";
        c.beginPath(); c.moveTo(x - w * 0.28, y - h - s * 0.42); c.lineTo(x, y - h - s * 0.78); c.lineTo(x + w * 0.28, y - h - s * 0.42);
        c.quadraticCurveTo(x, y - h - s * 0.3, x - w * 0.28, y - h - s * 0.42); c.fill();
      }
      c.fillStyle = "#8d5a3b"; c.fillRect(x - s * 0.15, y - s * 0.5, s * 0.3, s * 0.5);
      c.fillStyle = "#7fd0ff"; c.fillRect(x - w * 0.38, y - h * 0.75, s * 0.3, s * 0.28); c.fillRect(x + w * 0.38 - s * 0.3, y - h * 0.75, s * 0.3, s * 0.28);
      c.strokeStyle = "#ffffff"; c.lineWidth = 1.5;
      c.strokeRect(x - w * 0.38, y - h * 0.75, s * 0.3, s * 0.28); c.strokeRect(x + w * 0.38 - s * 0.3, y - h * 0.75, s * 0.3, s * 0.28);
      break;
    }
    case "cloud": {
      c.fillStyle = "rgba(255, 255, 255, 0.95)";
      circle(c, x - s * 0.6, y + s * 0.1, s * 0.45); circle(c, x + s * 0.6, y + s * 0.1, s * 0.45);
      circle(c, x - s * 0.15, y - s * 0.2, s * 0.55); circle(c, x + s * 0.3, y - s * 0.05, s * 0.5);
      c.fillRect(x - s * 0.6, y, s * 1.2, s * 0.55);
      break;
    }
    case "sun": {
      const col = P.sun[o.c % P.sun.length];
      c.strokeStyle = col; c.lineWidth = 3; c.lineCap = "round";
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        c.beginPath(); c.moveTo(x + Math.cos(a) * s * 0.85, y + Math.sin(a) * s * 0.85); c.lineTo(x + Math.cos(a) * s * 1.2, y + Math.sin(a) * s * 1.2); c.stroke();
      }
      c.fillStyle = col; circle(c, x, y, s * 0.7);
      break;
    }
    case "moon": {
      c.fillStyle = "#fff3c4"; c.shadowColor = "rgba(255, 243, 196, 0.7)"; c.shadowBlur = 18; circle(c, x, y, s); c.shadowBlur = 0;
      if (o.v) { c.fillStyle = "#1a1f4a"; circle(c, x + s * 0.45, y - s * 0.25, s * 0.85); }
      else { c.fillStyle = "rgba(200, 180, 120, 0.45)"; circle(c, x - s * 0.3, y - s * 0.2, s * 0.2); circle(c, x + s * 0.25, y + s * 0.3, s * 0.15); }
      break;
    }
    case "flower": {
      c.strokeStyle = "#2e7d32"; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - s * 1.2); c.stroke();
      c.fillStyle = "#43a047"; c.beginPath(); c.ellipse(x + s * 0.35, y - s * 0.5, s * 0.35, s * 0.15, -0.5, 0, Math.PI * 2); c.fill();
      const col = P.flower[o.c % P.flower.length];
      c.fillStyle = col;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; circle(c, x + Math.cos(a) * s * 0.42, y - s * 1.3 + Math.sin(a) * s * 0.42, s * 0.33); }
      c.fillStyle = col === "#ffd23f" ? "#e67e22" : "#ffd23f"; circle(c, x, y - s * 1.3, s * 0.26);
      break;
    }
    case "mushroom": {
      c.fillStyle = "#f5ead2"; c.fillRect(x - s * 0.2, y - s * 0.65, s * 0.4, s * 0.65);
      c.fillStyle = P.mushroom[o.c % P.mushroom.length];
      c.beginPath(); c.arc(x, y - s * 0.6, s * 0.75, Math.PI, 0); c.fill();
      if (o.v) { c.fillStyle = "#ffffff"; circle(c, x - s * 0.35, y - s * 0.85, s * 0.12); circle(c, x + s * 0.2, y - s * 1.05, s * 0.14); circle(c, x + s * 0.45, y - s * 0.75, s * 0.1); }
      break;
    }
    case "balloon": {
      c.strokeStyle = "rgba(60, 60, 60, 0.7)"; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(x, y + s * 0.85); c.quadraticCurveTo(x + s * 0.3, y + s * 1.3, x - s * 0.1, y + s * 1.7); c.stroke();
      const col = P.balloon[o.c % P.balloon.length];
      c.fillStyle = col; c.beginPath(); c.ellipse(x, y, s * 0.65, s * 0.82, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(x - s * 0.12, y + s * 0.95); c.lineTo(x + s * 0.12, y + s * 0.95); c.lineTo(x, y + s * 0.78); c.fill();
      c.fillStyle = "rgba(255, 255, 255, 0.55)"; circle(c, x - s * 0.22, y - s * 0.3, s * 0.15);
      break;
    }
    case "bird": {
      c.fillStyle = "#2d3436";
      c.beginPath(); c.ellipse(x, y, s * 0.55, s * 0.32, 0, 0, Math.PI * 2); c.fill();
      circle(c, x + s * 0.55, y - s * 0.2, s * 0.26);
      c.fillStyle = "#f39c12"; c.beginPath(); c.moveTo(x + s * 0.78, y - s * 0.24); c.lineTo(x + s * 1.05, y - s * 0.15); c.lineTo(x + s * 0.78, y - s * 0.08); c.fill();
      c.fillStyle = "#4b5459"; c.beginPath(); c.moveTo(x - s * 0.2, y - s * 0.1); c.lineTo(x - s * 0.05, y - s * 0.85); c.lineTo(x + s * 0.25, y - s * 0.1); c.fill();
      c.fillStyle = "#2d3436"; c.beginPath(); c.moveTo(x - s * 0.5, y); c.lineTo(x - s * 0.95, y - s * 0.25); c.lineTo(x - s * 0.9, y + s * 0.15); c.fill();
      break;
    }
    case "rock": {
      const col = P.rock[o.c % P.rock.length];
      c.fillStyle = col; c.beginPath(); c.ellipse(x, y - s * 0.3, s * 0.7, s * 0.4, 0, Math.PI, 0); c.lineTo(x + s * 0.7, y); c.lineTo(x - s * 0.7, y); c.fill();
      c.fillStyle = shade(col, 0.3); c.beginPath(); c.ellipse(x - s * 0.2, y - s * 0.45, s * 0.22, s * 0.1, -0.3, 0, Math.PI * 2); c.fill();
      break;
    }
    case "fish": {
      const col = P.fish[o.c % P.fish.length];
      c.fillStyle = col;
      c.beginPath(); c.moveTo(x - s * 0.55, y); c.lineTo(x - s * 1.0, y - s * 0.4); c.lineTo(x - s * 1.0, y + s * 0.4); c.fill();
      c.beginPath(); c.ellipse(x, y, s * 0.65, s * 0.38, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = shade(col, -0.25); c.fillRect(x - s * 0.15, y - s * 0.34, s * 0.12, s * 0.68);
      c.fillStyle = "#ffffff"; circle(c, x + s * 0.35, y - s * 0.08, s * 0.12);
      c.fillStyle = "#111111"; circle(c, x + s * 0.38, y - s * 0.08, s * 0.06);
      break;
    }
    case "boat": {
      c.fillStyle = "#5b3a22"; c.fillRect(x - 1.5, y - s * 1.7, 3, s * 1.45);
      c.fillStyle = "#ffffff"; c.beginPath(); c.moveTo(x + 3, y - s * 1.65); c.lineTo(x + s * 0.9, y - s * 0.35); c.lineTo(x + 3, y - s * 0.35); c.fill();
      c.fillStyle = "#f0f0f0"; c.beginPath(); c.moveTo(x - 3, y - s * 1.3); c.lineTo(x - s * 0.6, y - s * 0.35); c.lineTo(x - 3, y - s * 0.35); c.fill();
      if (o.v) { c.fillStyle = "#e74c3c"; c.beginPath(); c.moveTo(x, y - s * 1.7); c.lineTo(x - s * 0.4, y - s * 1.6); c.lineTo(x, y - s * 1.5); c.fill(); }
      c.fillStyle = P.boat[o.c % P.boat.length];
      c.beginPath(); c.moveTo(x - s, y - s * 0.3); c.lineTo(x + s, y - s * 0.3); c.lineTo(x + s * 0.7, y + s * 0.1); c.lineTo(x - s * 0.7, y + s * 0.1); c.fill();
      break;
    }
    case "star": {
      c.fillStyle = P.star[o.c % P.star.length];
      c.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k / 10) * Math.PI * 2, rr = k % 2 ? s * 0.42 : s;
        c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      c.fill();
      break;
    }
    case "seaweed": {
      c.strokeStyle = P.seaweed[o.c % P.seaweed.length]; c.lineWidth = 4; c.lineCap = "round";
      for (let k = -1; k <= 1; k++) {
        c.beginPath(); c.moveTo(x + k * 6, y);
        c.quadraticCurveTo(x + k * 6 + 10, y - s, x + k * 6 - 4, y - s * (1.7 + 0.2 * k)); c.stroke();
      }
      break;
    }
    case "building": {
      const col = P.building[o.c % P.building.length];
      c.fillStyle = col; c.fillRect(x - s / 2, y - o.h, s, o.h);
      c.fillStyle = shade(col, 0.15); c.fillRect(x - s / 2, y - o.h, s, 5);
      buildingWindows(o).forEach((w, k) => {
        c.fillStyle = o.win[k] ? "#ffd76b" : "rgba(255, 255, 255, 0.08)";
        c.fillRect(w.x - 4, w.y - 5, 8, 10);
      });
      break;
    }
    case "lamp": {
      c.fillStyle = "#3a4152"; c.fillRect(x - 2, y - s * 1.8, 4, s * 1.8);
      c.fillRect(x - s * 0.3, y - s * 1.85, s * 0.6, 4);
      const col = PALETTES.lamp[o.c % PALETTES.lamp.length];
      if (o.v) { c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 20; circle(c, x, y - s * 1.6, s * 0.28); c.shadowBlur = 0; }
      else { c.fillStyle = "#555c6e"; circle(c, x, y - s * 1.6, s * 0.28); }
      break;
    }
    case "snowman": {
      c.fillStyle = "#ffffff"; c.strokeStyle = "#c9d6e6"; c.lineWidth = 1.5;
      for (const [cy, r] of [[y - s * 0.55, s * 0.55], [y - s * 1.3, s * 0.4], [y - s * 1.85, s * 0.3]] as const) {
        c.beginPath(); c.arc(x, cy, r, 0, Math.PI * 2); c.fill(); c.stroke();
      }
      c.fillStyle = P.snowman[o.c % P.snowman.length];
      c.fillRect(x - s * 0.38, y - s * 1.62, s * 0.76, s * 0.14); c.fillRect(x + s * 0.12, y - s * 1.62, s * 0.14, s * 0.4);
      c.fillStyle = "#222"; circle(c, x - s * 0.1, y - s * 1.9, s * 0.05); circle(c, x + s * 0.1, y - s * 1.9, s * 0.05);
      circle(c, x, y - s * 1.3, s * 0.05); circle(c, x, y - s * 1.12, s * 0.05);
      c.fillStyle = "#f39c12"; c.beginPath(); c.moveTo(x, y - s * 1.84); c.lineTo(x + s * 0.28, y - s * 1.8); c.lineTo(x, y - s * 1.76); c.fill();
      if (o.v) { c.fillStyle = "#2d3436"; c.fillRect(x - s * 0.28, y - s * 2.12, s * 0.56, s * 0.07); c.fillRect(x - s * 0.18, y - s * 2.45, s * 0.36, s * 0.35); }
      break;
    }
    case "snowflake": {
      c.strokeStyle = "#ffffff"; c.lineWidth = 2; c.lineCap = "round";
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI;
        c.beginPath(); c.moveTo(x - Math.cos(a) * s, y - Math.sin(a) * s); c.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); c.stroke();
      }
      c.fillStyle = "#ffffff"; circle(c, x, y, s * 0.22);
      c.strokeStyle = "rgba(120, 160, 210, 0.7)"; c.lineWidth = 0.8; c.beginPath(); c.arc(x, y, s * 0.22, 0, Math.PI * 2); c.stroke();
      break;
    }
    case "gift": {
      const col = P.gift[o.c % P.gift.length];
      c.fillStyle = col; c.fillRect(x - s * 0.6, y - s, s * 1.2, s);
      c.fillStyle = shade(col, 0.2); c.fillRect(x - s * 0.68, y - s * 1.12, s * 1.36, s * 0.24);
      c.fillStyle = "#ffe066"; c.fillRect(x - s * 0.1, y - s * 1.12, s * 0.2, s * 1.12);
      if (o.v) {
        c.beginPath(); c.ellipse(x - s * 0.25, y - s * 1.22, s * 0.25, s * 0.13, -0.4, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(x + s * 0.25, y - s * 1.22, s * 0.25, s * 0.13, 0.4, 0, Math.PI * 2); c.fill();
      }
      break;
    }
    case "planet": {
      const col = P.planet[o.c % P.planet.length];
      if (o.v) { c.strokeStyle = shade(col, 0.45); c.lineWidth = s * 0.16; c.beginPath(); c.ellipse(x, y, s * 1.45, s * 0.38, -0.35, Math.PI, Math.PI * 2); c.stroke(); }
      const pg = c.createRadialGradient(x - s * 0.35, y - s * 0.35, s * 0.1, x, y, s);
      pg.addColorStop(0, shade(col, 0.35)); pg.addColorStop(1, shade(col, -0.25));
      c.fillStyle = pg; circle(c, x, y, s);
      c.fillStyle = "rgba(0, 0, 0, 0.12)"; c.fillRect(x - s * 0.9, y - s * 0.15, s * 1.8, s * 0.14);
      if (o.v) { c.strokeStyle = shade(col, 0.45); c.lineWidth = s * 0.16; c.beginPath(); c.ellipse(x, y, s * 1.45, s * 0.38, -0.35, 0, Math.PI); c.stroke(); }
      break;
    }
    case "rocket": {
      const col = P.rocket[o.c % P.rocket.length];
      if (o.v) { c.fillStyle = "#ffb142"; c.beginPath(); c.moveTo(x - s * 0.22, y + s * 0.7); c.lineTo(x, y + s * 1.3); c.lineTo(x + s * 0.22, y + s * 0.7); c.fill(); }
      c.fillStyle = col;
      c.beginPath(); c.moveTo(x - s * 0.35, y + s * 0.7); c.lineTo(x - s * 0.7, y + s * 0.95); c.lineTo(x - s * 0.35, y + s * 0.2); c.fill();
      c.fillStyle = "#eef2f8";
      c.beginPath(); c.moveTo(x, y - s * 1.1); c.quadraticCurveTo(x + s * 0.5, y - s * 0.4, x + s * 0.35, y + s * 0.7); c.lineTo(x - s * 0.35, y + s * 0.7); c.quadraticCurveTo(x - s * 0.5, y - s * 0.4, x, y - s * 1.1); c.fill();
      c.fillStyle = col;
      c.beginPath(); c.moveTo(x, y - s * 1.1); c.quadraticCurveTo(x + s * 0.32, y - s * 0.75, x + s * 0.4, y - s * 0.55); c.lineTo(x - s * 0.4, y - s * 0.55); c.quadraticCurveTo(x - s * 0.32, y - s * 0.75, x, y - s * 1.1); c.fill();
      c.beginPath(); c.moveTo(x + s * 0.35, y + s * 0.7); c.lineTo(x + s * 0.7, y + s * 0.95); c.lineTo(x + s * 0.35, y + s * 0.2); c.fill();
      c.fillStyle = "#54a0ff"; circle(c, x + s * 0.08, y - s * 0.15, s * 0.2);
      break;
    }
    case "ufo": {
      const col = P.ufo[o.c % P.ufo.length];
      c.fillStyle = "rgba(200, 240, 255, 0.75)"; c.beginPath(); c.ellipse(x, y - s * 0.25, s * 0.5, s * 0.45, 0, Math.PI, 0); c.fill();
      c.fillStyle = "#8a94a6"; c.beginPath(); c.ellipse(x, y, s * 1.1, s * 0.32, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = col; c.beginPath(); c.ellipse(x, y + s * 0.05, s * 0.9, s * 0.16, 0, 0, Math.PI * 2); c.fill();
      if (o.v) { c.fillStyle = "#fff6b0"; for (let k = -2; k <= 2; k++) circle(c, x + k * s * 0.38, y + s * 0.05, s * 0.08); }
      break;
    }
  }
  c.restore();
};

/** canvas 에 장면을 그린다 (캔버스 실제 크기에 맞춰 늘림) */
export const drawSpotScene = (canvas: HTMLCanvasElement, scene: SpotScene) => {
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(canvas.width / SPOT_W, 0, 0, canvas.height / SPOT_H, 0, 0);
  drawBackground(c, scene);
  for (const o of scene.objs) drawObj(c, o, scene.theme);
};
